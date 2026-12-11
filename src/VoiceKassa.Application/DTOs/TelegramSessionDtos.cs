using System.ComponentModel.DataAnnotations;

namespace VoiceKassa.Application.DTOs;

/// <summary>Telegram botga ulanish uchun havola.</summary>
public sealed record TelegramLinkResponse(string Url);

/// <summary>Telegram orqali tiklash tokenini yuborish so'rovi.</summary>
public sealed record RecoverByTelegramRequest
{
    [Required]
    [StringLength(43, MinimumLength = 43)]
    public required string Token { get; init; }
}
