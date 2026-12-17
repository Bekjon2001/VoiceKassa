using Microsoft.EntityFrameworkCore;
using VoiceKassa.Domain.Entities;

namespace VoiceKassa.DataLayer;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<Business> Businesses => Set<Business>();
    public DbSet<Staff> StaffMembers => Set<Staff>();
    public DbSet<SalaryHistory> SalaryHistories => Set<SalaryHistory>();
    public DbSet<Category> Categories => Set<Category>();
    public DbSet<Product> Products => Set<Product>();
    public DbSet<Table> Tables => Set<Table>();
    public DbSet<Order> Orders => Set<Order>();
    public DbSet<OrderItem> OrderItems => Set<OrderItem>();
    public DbSet<Reservation> Reservations => Set<Reservation>();
    public DbSet<TelegramLinkToken> TelegramLinkTokens => Set<TelegramLinkToken>();
    public DbSet<TableGuest> TableGuests => Set<TableGuest>();
    public DbSet<TableJoinCode> TableJoinCodes => Set<TableJoinCode>();
    public DbSet<InventoryTransaction> InventoryTransactions => Set<InventoryTransaction>();
    public DbSet<RestaurantOwner> RestaurantOwners => Set<RestaurantOwner>();
    public DbSet<UserAccount> UserAccounts => Set<UserAccount>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasDefaultSchema("voicekassa");

        // Kalit, ustun nomlari, uzunlik va decimal aniqligi har bir entity
        // faylida [Key]/[Column]/[MaxLength]/[ForeignKey] atributlari orqali
        // beriladi (VoiceKassa.Domain.Entities/*.cs). Bu yerda faqat
        // atribut orqali ifodalab bo'lmaydigan narsalar qoladi.

        modelBuilder.Entity<Product>(e =>
        {
            // Aliases vergul bilan ajratilgan matn sifatida saqlanadi.
            e.Property(x => x.Aliases)
                .HasConversion(
                    v => string.Join(',', v),
                    v => v.Split(',', StringSplitOptions.RemoveEmptyEntries).ToList());

            e.HasIndex(x => new { x.BusinessId, x.Name });
        });

        modelBuilder.Entity<Order>(e =>
        {
            e.HasIndex(x => new { x.BusinessId, x.CreatedAt });
            e.HasIndex(x => new { x.BusinessId, x.Status });
            e.HasIndex(x => x.ReservationId);
        });

        modelBuilder.Entity<Reservation>(e =>
        {
            // Faqat faol bronlar shu stol va sanada qayta bron qilishni bloklaydi.
            e.HasIndex(x => new { x.BusinessId, x.TableId, x.BookingDate })
                .IsUnique()
                .HasFilter("\"STATUS\" IN (0, 1)");
            // 6 raqamli kod butun tizimda yagona — takrorlanmasligi shart.
            e.HasIndex(x => x.Code).IsUnique();
            e.HasIndex(x => x.TelegramChatId)
                .HasDatabaseName("IX_RESERVATIONS_TELEGRAM_CHAT_ID");
        });

        modelBuilder.Entity<TelegramLinkToken>(e =>
        {
            e.HasIndex(x => x.TokenHash)
                .IsUnique()
                .HasDatabaseName("IX_TELEGRAM_LINK_TOKENS_TOKEN_HASH");
            e.HasIndex(x => new { x.ReservationId, x.UsedAt })
                .HasDatabaseName("IX_TELEGRAM_LINK_TOKENS_RESERVATION_ID_USED_AT");
            e.HasOne(x => x.Reservation)
                .WithMany()
                .HasForeignKey(x => x.ReservationId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TableGuest>(e =>
        {
            e.HasIndex(x => x.TokenHash)
                .IsUnique()
                .HasDatabaseName("IX_TABLE_GUESTS_TOKEN_HASH");
            e.HasOne(x => x.Reservation)
                .WithMany()
                .HasForeignKey(x => x.ReservationId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TableJoinCode>(e =>
        {
            e.HasIndex(x => new { x.BusinessId, x.Code })
                .HasDatabaseName("IX_TABLE_JOIN_CODES_BUSINESS_ID_CODE");
            e.Property(x => x.UsedCount).HasDefaultValue(0);
            e.HasOne(x => x.Reservation)
                .WithMany()
                .HasForeignKey(x => x.ReservationId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Staff>(e =>
        {
            e.HasIndex(x => new { x.BusinessId, x.Role });
            e.HasIndex(x => x.Login).IsUnique().HasFilter("\"LOGIN\" IS NOT NULL");
            e.HasIndex(x => x.AccessToken).IsUnique().HasFilter("\"ACCESS_TOKEN\" IS NOT NULL");
            e.HasMany(x => x.SalaryHistory)
                .WithOne(h => h!.Staff)
                .HasForeignKey(h => h.StaffId)
                .OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Table>(e =>
        {
            e.HasIndex(x => new { x.BusinessId, x.Status });
        });

        modelBuilder.Entity<InventoryTransaction>(e =>
        {
            e.HasIndex(x => new { x.BusinessId, x.ProductId, x.CreatedAt });
        });

        modelBuilder.Entity<RestaurantOwner>(e =>
        {
            e.HasIndex(x => x.Login).IsUnique();
            e.HasIndex(x => x.AccessToken).IsUnique();
            e.HasIndex(x => x.BusinessId).IsUnique();
        });

        modelBuilder.Entity<UserAccount>(e =>
        {
            e.HasIndex(x => x.Login).IsUnique();
        });
    }
}
