using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Authorization;
using VoiceKassa.AiServices;
using VoiceKassa.Application.DTOs;
using VoiceKassa.Application.Services;

namespace VoiceKassa.Api.Controllers;

[Route("[controller]/[action]")]
[ApiController]
[Authorize]
public class QueryController : ApiControllerBase
{
    private readonly QueryService _queryService;
    private readonly BusinessService _businessService;
    private readonly EdgeTtsService _ttsService;

    public QueryController(QueryService queryService, BusinessService businessService, EdgeTtsService ttsService)
    {
        _queryService = queryService;
        _businessService = businessService;
        _ttsService = ttsService;
    }

    /// <summary>
    /// Biznes egasi tabiiy tilda savol beradi: "bugun qancha savdo bo'ldi?",
    /// "eng ko'p nima sotildi?" - javob faqat haqiqiy bazadagi ma'lumotlar
    /// asosida beriladi (AI raqam o'ylab topmaydi).
    /// </summary>
    [HttpPost("ask")]
    public async Task<IActionResult> Ask([FromBody] AskQuestionRequest request, CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(request.BusinessId);
        if (accessError is not null) return accessError;
        if (!IsSuperAdminRole)
        {
            var access = await _businessService.AuthorizeOwnerAsync(
                request.BusinessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
            if (!access.Success) return Unauthorized(new { error = access.Error });
        }
        var response = await _queryService.AskAsync(request, ct);
        return Ok(response);
    }

    /// <summary>
    /// Super Admin platforma darajasidagi savol beradi: "qancha restoran bor?",
    /// "muddati tugagan obunalar nechta?" - javob faqat haqiqiy bazadagi
    /// barcha bizneslar/obunalar asosida beriladi.
    /// </summary>
    [HttpPost("ask-super")]
    public async Task<IActionResult> AskSuperAdmin([FromBody] AskSuperAdminRequest request, CancellationToken ct)
    {
        if (!await IsSuperAdmin(ct))
            return Unauthorized(new { error = "Super Admin sifatida kiring." });

        if (string.IsNullOrWhiteSpace(request.Question))
            return BadRequest(new { error = "Savol bo'sh bo'lishi mumkin emas." });

        var response = await _queryService.AskSuperAdminAsync(request.Question.Trim(), ct);
        return Ok(response);
    }

    /// <summary>
    /// Super Admin Jarvis (ovozli yordamchi) uchun: matnni AI tahlil qiladi —
    /// buyruq bo'lsa bajariladigan amal (action) qaytadi (uni frontend bajaradi),
    /// savol bo'lsa matn javobi qaytadi. Gemini function calling ishlatiladi.
    /// </summary>
    [HttpPost("jarvis")]
    [SuperAdminReadOnly]
    public async Task<IActionResult> JarvisCommand([FromBody] JarvisCommandRequest request, CancellationToken ct)
    {
        if (!await IsSuperAdmin(ct))
            return Unauthorized(new { error = "Super Admin sifatida kiring." });

        if (string.IsNullOrWhiteSpace(request.Text))
            return BadRequest(new { error = "Matn bo'sh bo'lishi mumkin emas." });

        var sessionKey = Request.Headers["X-Super-Admin-Token"].FirstOrDefault();
        var response = await _queryService.JarvisCommandAsync(request.Text.Trim(), sessionKey, ct);
        return Ok(response);
    }

    /// <summary>
    /// Odiy Admin (biznes egasi) Jarvis (ovozli yordamchi) uchun: owner token
    /// bilan biznes tekshiriladi va AI faqat shu biznes konteksti bilan tahlil
    /// qiladi — buyruq (navigate/open_form) yoki savol javobi qaytadi.
    /// 
    /// Legacy compatibility: ba'zi eski frontend/client'lar "Query/JarvisCommand/owner-jarvis"
    /// yo'liga murojaat qiladi. Bu yerdagi eski URL ni ham qabul qilamiz.
    /// </summary>
    [HttpPost("owner-jarvis")]
    [HttpPost("/Query/JarvisCommand/owner-jarvis")]
    public async Task<IActionResult> OwnerJarvisCommand([FromBody] OwnerJarvisCommandRequest request, CancellationToken ct)
    {
        if (request.BusinessId <= 0)
            return BadRequest(new { error = "BusinessId noto'g'ri." });

        if (string.IsNullOrWhiteSpace(request.Text))
            return BadRequest(new { error = "Matn bo'sh bo'lishi mumkin emas." });

        var token = Request.Headers["X-Owner-Token"].FirstOrDefault();
        var access = await _businessService.AuthorizeOwnerAsync(request.BusinessId, token, ct);
        if (!access.Success)
            return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });

        // Suhbat xotirasi kaliti: har bir biznes uchun alohida tarix saqlanadi
        var response = await _queryService.OwnerJarvisCommandAsync(request.BusinessId, request.Text.Trim(), $"owner:{request.BusinessId}", ct);
        return Ok(response);
    }

    /// <summary>
    /// Super Admin AI yordamchi javobini o'zbekcha tabiiy ovoz (TTS) bilan o'qish.
    /// Microsoft Edge read-aloud (Bing) nervli ovozi ishlatiladi — bepul, kalitsiz:
    ///   uz-UZ-MadinaNeural (ayol), uz-UZ-SardorNeural (erkak).
    /// Brauzerning standart speechSynthesis ovozi bilan solishtirganda ancha sifatli.
    /// </summary>
    [HttpGet("speak-super")]
    public async Task<IActionResult> SpeakSuper([FromQuery] string text, [FromQuery] string? voice, CancellationToken ct)
    {
        if (!await IsSuperAdmin(ct))
            return Unauthorized(new { error = "Super Admin sifatida kiring." });

        if (string.IsNullOrWhiteSpace(text))
            return BadRequest(new { error = "Matn bo'sh bo'lishi mumkin emas." });

        return await SpeakInternalAsync(text, voice, ct);
    }

    /// <summary>
    /// Odiy Admin (biznes egasi) Jarvis javobini o'zbekcha tabiiy ovoz (TTS)
    /// bilan o'qish — owner token bilan tekshiriladi.
    /// </summary>
    [HttpGet("speak-owner")]
    public async Task<IActionResult> SpeakOwner([FromQuery] long businessId, [FromQuery] string text, [FromQuery] string? voice, CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(businessId);
        if (accessError is not null) return accessError;
        if (!IsSuperAdminRole)
        {
            var access = await _businessService.AuthorizeOwnerAsync(
                businessId, Request.Headers["X-Owner-Token"].FirstOrDefault(), ct);
            if (!access.Success)
                return Unauthorized(new { error = access.Error ?? "Ruxsat yo'q." });
        }

        if (string.IsNullOrWhiteSpace(text))
            return BadRequest(new { error = "Matn bo'sh bo'lishi mumkin emas." });

        return await SpeakInternalAsync(text, voice, ct);
    }

    /// <summary>Edge TTS (Bing) nervli ovozi — bepul, kalitsiz: uz-UZ-MadinaNeural (ayol), uz-UZ-SardorNeural (erkak).</summary>
    private async Task<IActionResult> SpeakInternalAsync(string text, string? voice, CancellationToken ct)
    {
        try
        {
            // voice berilmasa — til avtomatik aniqlanadi: kirill matn → ruscha
            // ovoz (ru-RU-SvetlanaNeural), o'zbekcha matn → uz-UZ-MadinaNeural.
            var bytes = await _ttsService.SynthesizeAsync(text.Trim(), voice, ct);
            return File(bytes, "audio/mpeg");
        }
        catch (OperationCanceledException)
        {
            return StatusCode(499, new { error = "Ovozlash vaqti tugadi." });
        }
        catch (Exception)
        {
            return StatusCode(502, new { error = "Ovoz xizmati hozircha ishlamayapti." });
        }
    }

    /// <summary>Berilgan sana oralig'i uchun tayyor raqamli hisobot.</summary>
    [HttpGet("summary")]
    public async Task<IActionResult> GetSummary(
        [FromQuery] long businessId,
        [FromQuery] DateTime? fromDate,
        [FromQuery] DateTime? toDate,
        CancellationToken ct)
    {
        var accessError = EnsureBusinessReadAccess(businessId, VoiceKassa.Domain.Enums.StaffRole.Cashier);
        if (accessError is not null) return accessError;
        if (IsCashierRole && (fromDate.HasValue || toDate.HasValue))
            return Forbid();

        // Sana berilmasa — bugungi kun O'zbekiston vaqti (UTC+5) bo'yicha olinadi,
        // shunda "bugungi savdo" mahalliy yarim tunda almashadi.
        var (todayFromUtc, todayToUtc) = LocalClock.TodayRangeUtc();
        var fromUtc = IsCashierRole ? todayFromUtc : fromDate?.ToUniversalTime() ?? todayFromUtc;
        var toUtc = IsCashierRole ? todayToUtc : toDate?.ToUniversalTime() ?? todayToUtc;

        var summary = await _queryService.GetSummaryAsync(businessId, fromUtc, toUtc, ct);
        return Ok(summary);
    }

    private Task<bool> IsSuperAdmin(CancellationToken ct) =>
        _businessService.IsSuperAdminTokenAsync(Request.Headers["X-Super-Admin-Token"].FirstOrDefault(), ct);
}
