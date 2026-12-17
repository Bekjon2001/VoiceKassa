using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace VoiceKassa.Domain.Entities;

[Table("TABLE_JOIN_CODES", Schema = "voicekassa")]
public class TableJoinCode
{
    [Key]
    [Column("ID")]
    [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
    public long Id { get; set; }

    [Column("RESERVATION_ID")]
    public long ReservationId { get; set; }

    [Column("BUSINESS_ID")]
    public long BusinessId { get; set; }

    [Column("CODE")]
    [MaxLength(8)]
    public string Code { get; set; } = string.Empty;

    [Column("EXPIRES_AT", TypeName = "timestamp with time zone")]
    public DateTime ExpiresAt { get; set; }

    [Column("MAX_USES")]
    public int MaxUses { get; set; }

    [Column("USED_COUNT")]
    public int UsedCount { get; set; }

    [Column("CREATED_AT", TypeName = "timestamp with time zone")]
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    [ForeignKey(nameof(ReservationId))]
    public virtual Reservation? Reservation { get; set; }
}
