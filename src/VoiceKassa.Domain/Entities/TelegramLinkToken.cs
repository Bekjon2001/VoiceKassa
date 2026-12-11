using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace VoiceKassa.Domain.Entities;

[Table("TELEGRAM_LINK_TOKENS", Schema = "voicekassa")]
public class TelegramLinkToken
{
    [Key]
    [Column("ID")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("RESERVATION_ID")]
    public long ReservationId { get; set; }

    [Column("TOKEN_HASH")]
    [MaxLength(64)]
    public string TokenHash { get; set; } = string.Empty;

    [Column("PURPOSE")]
    [MaxLength(10)]
    public string Purpose { get; set; } = string.Empty;

    [Column("EXPIRES_AT")]
    public DateTime ExpiresAt { get; set; }

    [Column("USED_AT")]
    public DateTime? UsedAt { get; set; }

    [Column("CREATED_AT")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [ForeignKey(nameof(ReservationId))]
    public virtual Reservation? Reservation { get; set; }
}
