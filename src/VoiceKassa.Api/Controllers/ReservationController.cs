using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Options;
using System.Text.RegularExpressions;
using VoiceKassa.Api.Configuration;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Services;

namespace VoiceKassa.Api.Controllers;

/// <summary>
/// Bron tizimi. Ega va menejer bron yaratadi; ega bronni boshqaradi,
/// ofitsiant ro'yxatni ko'radi va walk-in bron kiritishi mumkin.
/// Mijoz uchun kod bilan kirish (enter) urinishlari cheklangan.
/// </summary>
[Route("[controller]/[action]")]
[ApiController]
[Authorize]
public class ReservationController : ApiControllerBase
{
    private readonly ReservationService _reservationService;
    private readonly BusinessService _businessService;
    private readonly ReservationEnterLimiter _enterLimiter;
    private readonly TelegramOptions _telegramOptions;

    public ReservationController(
        ReservationService reservationService,
        BusinessService businessService,
        ReservationEnterLimiter enterLimiter,
        IOptions<TelegramOptions> telegramOptions)
    {
        _reservationService = reservationService;
        _businessService = businessService;
        _enterLimiter = enterLimiter;
        _telegramOptions = telegramOptions.Value;
    }

    /// <summary>Yangi bron yaratish (X-Owner-Token).</summary>
    [HttpPost("create")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> Create([FromBody] CreateReservationRequest request, CancellationToken ct)
    {
        if (IsWaiterRole)
            return StatusCode(StatusCodes.Status403Forbidden,
                new { error = "Ofitsiant yangi bron yarata olmaydi." });

        var access = await _businessService.AuthorizeBusinessStaffAsync(
            request.BusinessId,
            Request.Headers["X-Owner-Token"].FirstOrDefault(),
            ct);
        if (!access.Success) return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        var (success, error, reservation) = await _reservationService.CreateAsync(request, ct);
        return success ? Ok(reservation) : BadRequest(new { error });
    }

    /// <summary>Bronlar ro'yxati (X-Owner-Token). ?bookingDate=yyyy-MM-dd ixtiyoriy filtr.</summary>
    [HttpGet("list/{businessId:long}")]
    public async Task<IActionResult> GetList(long businessId, [FromQuery] DateTime? bookingDate, CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(businessId, VoiceKassa.Domain.Enums.StaffRole.Waiter);
        if (accessError is not null) return accessError;
        if (IsSuperAdminRole)
            return Ok(await _reservationService.GetListAsync(businessId, bookingDate, ct));
        var access = await _businessService.AuthorizeBusinessStaffAsync(
            businessId,
            Request.Headers["X-Owner-Token"].FirstOrDefault(),
            ct,
            VoiceKassa.Domain.Enums.StaffRole.Waiter);
        if (!access.Success) return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        var list = await _reservationService.GetListAsync(businessId, bookingDate, ct);
        return Ok(list);
    }

    /// <summary>
    /// Kod bilan kirish (enter) — ochiq endpoint, lekin urinishlar soni
    /// cheklangan (har IP uchun 10 daqiqada 5 urinish). Muvaffaqiyatdan
    /// keyin SESSION_TOKEN qaytariladi — u X-Table-Token sifatida ishlatiladi.
    /// </summary>
    [HttpPost("enter")]
    [AllowAnonymous]
    [SuperAdminReadOnly]
    public async Task<IActionResult> Enter([FromBody] EnterReservationRequest request, CancellationToken ct)
    {
        var clientKey = HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        if (!_enterLimiter.TryEnter(clientKey))
            return StatusCode(StatusCodes.Status429TooManyRequests,
                new { error = "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring." });

        var sessionToken = Request.Headers["X-Table-Token"].FirstOrDefault();
        var (success, error, result) = await _reservationService.EnterByCodeAsync(request, ct, sessionToken);
        if (success)
        {
            _enterLimiter.Reset(clientKey);
            return Ok(result);
        }
        return BadRequest(new { error });
    }

    /// <summary>Joyida bron (walkin) — mijoz hozir stolga o'tirdi (X-Owner-Token).</summary>
    [HttpPost("walkin")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> WalkIn([FromBody] WalkInReservationRequest request, CancellationToken ct)
    {
        var access = await _businessService.AuthorizeBusinessStaffAsync(
            request.BusinessId,
            Request.Headers["X-Owner-Token"].FirstOrDefault(),
            ct,
            VoiceKassa.Domain.Enums.StaffRole.Waiter);
        if (!access.Success) return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        var (success, error, result) = await _reservationService.WalkInAsync(request, ct);
        return success ? Ok(result) : BadRequest(new { error });
    }

    /// <summary>Bronni bekor qilish (X-Owner-Token). Sessiya tokeni o'chiriladi.</summary>
    [HttpPost("cancel/{reservationId:long}")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> Cancel(long reservationId, [FromQuery] long businessId, CancellationToken ct)
    {
        var access = await _businessService.AuthorizeOwnerAsync(businessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
        if (!access.Success) return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        var (success, error, reservation) = await _reservationService.CancelAsync(reservationId, businessId, ct);
        return success ? Ok(reservation) : BadRequest(new { error });
    }

    /// <summary>Bron kodini qayta berish (yangi yagona kod) — X-Owner-Token.</summary>
    [HttpPost("regenerate-code/{reservationId:long}")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> RegenerateCode(long reservationId, [FromQuery] long businessId, CancellationToken ct)
    {
        var access = await _businessService.AuthorizeOwnerAsync(businessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
        if (!access.Success) return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        var (success, error, reservation) = await _reservationService.RegenerateCodeAsync(reservationId, businessId, ct);
        return success ? Ok(reservation) : BadRequest(new { error });
    }

    /// <summary>
    /// Mijoz uchun: berilgan sanada bronda bo'lmagan va sig'imi yetishadigan stollar.
    /// (Token shart emas — QR/skaner yoki menyudan stol tanlash uchun.)
    /// </summary>
    [HttpGet("available")]
    [AllowAnonymous]
    public async Task<IActionResult> GetAvailable(
        [FromQuery] long businessId, [FromQuery] DateTime date, [FromQuery] int guests = 1, CancellationToken ct = default)
    {
        var list = await _reservationService.GetAvailableTablesAsync(businessId, date, guests, ct);
        return Ok(list);
    }

    /// <summary>
    /// Mijoz bo'sh stolni tanladi (anonymous, kodsiz). Bron "Arrived" holatida
    /// yaratiladi va SESSION_TOKEN qaytariladi — u X-Table-Token sifatida ishlatiladi.
    /// </summary>
    [HttpPost("select-table")]
    [AllowAnonymous]
    public async Task<IActionResult> SelectTable([FromBody] SelectTableRequest request, CancellationToken ct)
    {
        var sessionToken = Request.Headers["X-Table-Token"].FirstOrDefault();
        var (success, error, result) = await _reservationService.SelectTableAsync(request, ct, sessionToken);
        if (success) return Ok(result);
        return BadRequest(new { error });
    }

    /// <summary>Mijozning stol sessiyasini bo'shatadi yoki faqat guest tokenini bekor qiladi.</summary>
    [HttpPost("release")]
    [AllowAnonymous]
    public async Task<IActionResult> Release(CancellationToken ct)
    {
        var result = await _reservationService.ReleaseTableSessionAsync(
            Request.Headers["X-Table-Token"].FirstOrDefault(), ct);
        if (result.Success) return Ok();
        if (result.Conflict) return Conflict(new { error = result.Error });
        return Unauthorized(new { error = result.Error });
    }

    /// <summary>Telegram bot funksiyasi yoqilganligini tekshiradi.</summary>
    [HttpGet("telegram-status")]
    [AllowAnonymous]
    public IActionResult TelegramStatus()
    {
        if (string.IsNullOrWhiteSpace(_telegramOptions.BotToken))
            return NotFound();
        return IsValidTelegramUsername(_telegramOptions.BotUsername) ? NoContent() : StatusCode(503);
    }

    /// <summary>Faol stol sessiyasini Telegram hisobiga bog'lash havolasini yaratadi.</summary>
    [HttpPost("telegram-link")]
    [AllowAnonymous]
    public async Task<IActionResult> TelegramLink(CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_telegramOptions.BotToken))
            return NotFound();
        if (!IsValidTelegramUsername(_telegramOptions.BotUsername))
            return StatusCode(503, new { error = "Telegram bot sozlamalari to'liq emas." });

        var token = await _reservationService.CreateTelegramLinkTokenAsync(
            Request.Headers["X-Table-Token"].FirstOrDefault(), ct);
        if (token is null)
            return Unauthorized(new { error = "Faol stol sessiyasi topilmadi." });

        var username = _telegramOptions.BotUsername!.Trim().TrimStart('@');
        return Ok(new TelegramLinkResponse($"https://t.me/{username}?start={token}"));
    }

    /// <summary>Telegram orqali bir martalik token bilan stol sessiyasini tiklaydi.</summary>
    [HttpPost("recover-telegram")]
    [AllowAnonymous]
    public async Task<IActionResult> RecoverByTelegram(
        [FromBody] RecoverByTelegramRequest request, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(_telegramOptions.BotToken))
            return NotFound();

        var clientKey = "telegram-recover:" +
            (HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown");
        if (!_enterLimiter.TryEnter(clientKey))
            return StatusCode(StatusCodes.Status429TooManyRequests,
                new { error = "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring." });

        var result = await _reservationService.RecoverByTelegramTokenAsync(request.Token, ct);
        if (result is null)
            return BadRequest(new { error = "Tiklash havolasi noto'g'ri, ishlatilgan yoki muddati o'tgan." });

        _enterLimiter.Reset(clientKey);
        return Ok(result);
    }

    private static bool IsValidTelegramUsername(string? username)
    {
        if (string.IsNullOrWhiteSpace(username)) return false;
        var value = username.Trim().TrimStart('@');
        return Regex.IsMatch(value, "^[A-Za-z0-9_]{5,32}$");
    }
}