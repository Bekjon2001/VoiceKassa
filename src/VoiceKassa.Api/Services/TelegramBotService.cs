using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Options;
using VoiceKassa.Api.Configuration;
using VoiceKassa.Application.Services;

namespace VoiceKassa.Api.Services;

public sealed class TelegramBotService : BackgroundService
{
    private const int LongPollSeconds = 25;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IServiceScopeFactory _scopeFactory;
    private readonly string _botToken;
    private readonly PublicOptions _publicOptions;
    private readonly ILogger<TelegramBotService> _logger;
    private readonly HttpClient _httpClient = new() { Timeout = TimeSpan.FromSeconds(35) };
    private long _nextUpdateOffset;

    public TelegramBotService(
        IServiceScopeFactory scopeFactory,
        IOptions<TelegramOptions> telegramOptions,
        IOptions<PublicOptions> publicOptions,
        ILogger<TelegramBotService> logger)
    {
        _scopeFactory = scopeFactory;
        _botToken = telegramOptions.Value.BotToken?.Trim() ?? string.Empty;
        _publicOptions = publicOptions.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (string.IsNullOrWhiteSpace(_botToken))
        {
            _logger.LogWarning("Telegram bot service started without a bot token and will remain disabled.");
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var completed = await PollUpdatesAsync(stoppingToken);
                if (!completed)
                    await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (HttpRequestException exception)
            {
                _logger.LogWarning("Telegram polling network error ({ExceptionType}); retrying.", exception.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
            catch (JsonException exception)
            {
                _logger.LogWarning("Telegram polling response was invalid ({ExceptionType}); retrying.", exception.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
            catch (Exception exception)
            {
                _logger.LogError("Telegram update processing failed ({ExceptionType}); polling will continue.", exception.GetType().Name);
                await Task.Delay(TimeSpan.FromSeconds(3), stoppingToken);
            }
        }
    }

    private async Task<bool> PollUpdatesAsync(CancellationToken cancellationToken)
    {
        var uri = BuildApiUrl("getUpdates") +
            $"?offset={_nextUpdateOffset}&timeout={LongPollSeconds}&allowed_updates=%5B%22message%22%5D";
        using var response = await _httpClient.GetAsync(uri, cancellationToken);
        if (response.StatusCode == HttpStatusCode.TooManyRequests)
        {
            var retryAfter = await ReadRetryAfterAsync(response, cancellationToken);
            _logger.LogWarning("Telegram getUpdates rate limited; retrying after {RetryAfterSeconds} seconds.", retryAfter);
            await Task.Delay(TimeSpan.FromSeconds(retryAfter), cancellationToken);
            return true;
        }
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Telegram getUpdates returned HTTP {StatusCode}.", (int)response.StatusCode);
            return false;
        }

        await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
        using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
        var root = document.RootElement;
        if (!root.TryGetProperty("ok", out var ok) || !ok.GetBoolean())
        {
            var code = root.TryGetProperty("error_code", out var errorCode) ? errorCode.GetInt32() : 0;
            if (code == (int)HttpStatusCode.TooManyRequests)
            {
                var retryAfter = root.TryGetProperty("parameters", out var parameters) &&
                    parameters.TryGetProperty("retry_after", out var retryAfterElement) &&
                    retryAfterElement.TryGetInt32(out var seconds)
                        ? Math.Clamp(seconds, 1, 60)
                        : 5;
                _logger.LogWarning("Telegram getUpdates rate limited; retrying after {RetryAfterSeconds} seconds.", retryAfter);
                await Task.Delay(TimeSpan.FromSeconds(retryAfter), cancellationToken);
                return true;
            }
            _logger.LogWarning("Telegram getUpdates returned API error {ErrorCode}.", code);
            return false;
        }
        if (!root.TryGetProperty("result", out var result) || result.ValueKind != JsonValueKind.Array)
            return true;

        foreach (var update in result.EnumerateArray())
        {
            if (!update.TryGetProperty("update_id", out var updateIdElement) ||
                !updateIdElement.TryGetInt64(out var updateId))
                continue;

            if (update.TryGetProperty("message", out var message))
                await ProcessMessageAsync(message, cancellationToken);

            _nextUpdateOffset = Math.Max(_nextUpdateOffset, updateId + 1);
        }
        return true;
    }

    private async Task ProcessMessageAsync(JsonElement message, CancellationToken cancellationToken)
    {
        if (!message.TryGetProperty("chat", out var chat) ||
            !chat.TryGetProperty("type", out var chatType) ||
            !string.Equals(chatType.GetString(), "private", StringComparison.Ordinal) ||
            !chat.TryGetProperty("id", out var chatIdElement) ||
            !chatIdElement.TryGetInt64(out var chatId) ||
            !message.TryGetProperty("text", out var textElement))
            return;

        var text = textElement.GetString()?.Trim();
        if (string.IsNullOrEmpty(text)) return;

        var parts = text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        var command = parts.Length > 0 ? parts[0].Split('@')[0] : string.Empty;
        if (string.Equals(command, "/start", StringComparison.OrdinalIgnoreCase))
        {
            if (parts.Length > 1)
            {
                await LinkChatAsync(chatId, parts[1], cancellationToken);
                return;
            }

            await SendRecoveryLinkAsync(chatId, cancellationToken);
            return;
        }

        if (string.Equals(text, "Buyurtmamni ochish", StringComparison.OrdinalIgnoreCase))
            await SendRecoveryLinkAsync(chatId, cancellationToken);
    }

    private async Task LinkChatAsync(long chatId, string payload, CancellationToken cancellationToken)
    {
        using var scope = _scopeFactory.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<ReservationService>();
        var reservation = await service.LinkTelegramChatAsync(payload, chatId, cancellationToken);
        if (reservation is null)
        {
            await SendMessageAsync(chatId,
                "Ulanish havolasi noto'g'ri yoki muddati o'tgan. Menyudan qayta urinib ko'ring.",
                null, cancellationToken);
            return;
        }

        var tableName = reservation.Table?.Name ?? $"Stol {reservation.TableId}";
        var keyboard = new
        {
            keyboard = new[] { new[] { new { text = "Buyurtmamni ochish" } } },
            resize_keyboard = true,
        };
        await SendMessageAsync(chatId, $"{tableName} Telegramga ulandi.", keyboard, cancellationToken);
    }

    private async Task SendRecoveryLinkAsync(long chatId, CancellationToken cancellationToken)
    {
        if (!Uri.TryCreate(_publicOptions.BaseUrl?.Trim().TrimEnd('/'), UriKind.Absolute, out var baseUri) ||
            (baseUri.Scheme != Uri.UriSchemeHttps && baseUri.Scheme != Uri.UriSchemeHttp))
        {
            _logger.LogError("Telegram recovery link could not be created because Public:BaseUrl is missing or invalid.");
            await SendMessageAsync(chatId, "Tiklash havolasini yaratib bo'lmadi. Iltimos, xodimga murojaat qiling.",
                null, cancellationToken);
            return;
        }

        using var scope = _scopeFactory.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<ReservationService>();
        var (reservation, token) = await service.CreateTelegramRecoveryTokenAsync(chatId, cancellationToken);
        if (reservation is null || token is null)
        {
            await SendMessageAsync(chatId, "Faol stolingiz topilmadi.", null, cancellationToken);
            return;
        }

        var link = new Uri(baseUri, $"/recover.html?t={Uri.EscapeDataString(token)}").ToString();
        var keyboard = new
        {
            inline_keyboard = new[]
            {
                new[] { new { text = "Sessiyani tiklash", url = link } },
            },
        };
        var tableName = reservation.Table?.Name ?? $"Stol {reservation.TableId}";
        await SendMessageAsync(chatId, $"{tableName} uchun sessiyani tiklash:", keyboard, cancellationToken);
    }

    private async Task SendMessageAsync(
        long chatId, string text, object? replyMarkup, CancellationToken cancellationToken)
    {
        var payloadValues = new Dictionary<string, object>
        {
            ["chat_id"] = chatId,
            ["text"] = text,
        };
        if (replyMarkup is not null)
            payloadValues["reply_markup"] = replyMarkup;
        var payload = JsonSerializer.Serialize(payloadValues, JsonOptions);
        using var content = new StringContent(payload, Encoding.UTF8, "application/json");

        try
        {
            using var response = await _httpClient.PostAsync(BuildApiUrl("sendMessage"), content, cancellationToken);
            if (response.StatusCode == HttpStatusCode.TooManyRequests)
            {
                _logger.LogWarning("Telegram sendMessage was rate limited.");
                return;
            }
            if (!response.IsSuccessStatusCode)
            {
                _logger.LogWarning("Telegram sendMessage returned HTTP {StatusCode}.", (int)response.StatusCode);
                return;
            }

            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            if (!document.RootElement.TryGetProperty("ok", out var ok) || !ok.GetBoolean())
            {
                var code = document.RootElement.TryGetProperty("error_code", out var errorCode)
                    ? errorCode.GetInt32()
                    : 0;
                _logger.LogWarning("Telegram sendMessage returned API error {ErrorCode}.", code);
            }
        }
        catch (HttpRequestException exception)
        {
            _logger.LogWarning("Telegram sendMessage network error ({ExceptionType}).", exception.GetType().Name);
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning("Telegram sendMessage timed out.");
        }
    }

    private async Task<int> ReadRetryAfterAsync(HttpResponseMessage response, CancellationToken cancellationToken)
    {
        try
        {
            await using var stream = await response.Content.ReadAsStreamAsync(cancellationToken);
            using var document = await JsonDocument.ParseAsync(stream, cancellationToken: cancellationToken);
            if (document.RootElement.TryGetProperty("parameters", out var parameters) &&
                parameters.ValueKind == JsonValueKind.Object &&
                parameters.TryGetProperty("retry_after", out var retryAfter) &&
                retryAfter.TryGetInt32(out var seconds))
                return Math.Clamp(seconds, 1, 60);
        }
        catch (JsonException)
        {
            _logger.LogWarning("Telegram rate-limit response did not contain valid retry metadata.");
        }

        return 5;
    }

    private string BuildApiUrl(string method) =>
        $"https://api.telegram.org/bot{_botToken}/{method}";

    public override void Dispose()
    {
        _httpClient.Dispose();
        base.Dispose();
    }
}
