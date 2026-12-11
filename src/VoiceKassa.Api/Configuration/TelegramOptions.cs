namespace VoiceKassa.Api.Configuration;

public sealed class TelegramOptions
{
    public string? BotToken { get; set; }
    public string? BotUsername { get; set; }
}

public sealed class PublicOptions
{
    public string? BaseUrl { get; set; }
}
