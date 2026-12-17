using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace VoiceKassa.Domain.Entities;

[Table("TABLE_GUESTS", Schema = "voicekassa")]
public class TableGuest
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

    [Column("GUEST_NAME")]
    [MaxLength(60)]
    public string? GuestName { get; set; }

    [Column("CREATED_AT", TypeName = "timestamp with time zone")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [Column("REVOKED_AT", TypeName = "timestamp with time zone")]
    public DateTime? RevokedAt { get; set; }

    [ForeignKey(nameof(ReservationId))]
    public virtual Reservation? Reservation { get; set; }
}
