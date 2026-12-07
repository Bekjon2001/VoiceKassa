using Microsoft.EntityFrameworkCore;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.Application.Services;
using VoiceKassa.DataLayer;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;

namespace VoiceKassa.DataLayer.Repository;

public class BusinessRepository : IBusinessRepository
{
    private readonly AppDbContext _db;

    public BusinessRepository(AppDbContext db) => _db = db;

    public Task<bool> HasSuperAdminAsync(CancellationToken ct = default) =>
        _db.UserAccounts.AnyAsync(x => x.IsSuperAdmin && x.IsActive, ct);

    public async Task<UserAccount> CreateUserAccountAsync(UserAccount account, CancellationToken ct = default)
    {
        _db.UserAccounts.Add(account);
        await _db.SaveChangesAsync(ct);
        return account;
    }

    public Task<UserAccount?> GetUserByLoginAsync(string login, CancellationToken ct = default) =>
        _db.UserAccounts.FirstOrDefaultAsync(x => x.Login == login && x.IsActive, ct);

    public Task<UserAccount?> GetSuperAdminByTokenAsync(string token, CancellationToken ct = default) =>
        _db.UserAccounts.FirstOrDefaultAsync(x => x.AccessToken == token && x.IsActive && x.IsSuperAdmin, ct);

    public async Task<RestaurantOwner> CreateRestaurantOwnerAsync(RestaurantOwner owner, CancellationToken ct = default)
    {
        _db.RestaurantOwners.Add(owner);
        await _db.SaveChangesAsync(ct);
        return owner;
    }

    public Task<RestaurantOwner?> GetOwnerByLoginAsync(string login, CancellationToken ct = default) =>
        _db.RestaurantOwners.FirstOrDefaultAsync(o => o.Login == login, ct);

    public Task<RestaurantOwner?> GetOwnerByIdAsync(long ownerId, CancellationToken ct = default) =>
        _db.RestaurantOwners.FirstOrDefaultAsync(o => o.Id == ownerId, ct);

    public async Task<bool> UpdateOwnerAccessTokenAsync(long ownerId, string token, CancellationToken ct = default)
    {
        var owner = await _db.RestaurantOwners.FindAsync(new object[] { ownerId }, ct);
        if (owner is null) return false;
        owner.AccessToken = token;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public Task<RestaurantOwner?> GetOwnerByTokenAsync(string token, CancellationToken ct = default) =>
        _db.RestaurantOwners.FirstOrDefaultAsync(o => o.AccessToken == token && o.IsActive, ct);

    public Task<RestaurantOwner?> GetOwnerByBusinessIdAsync(long businessId, CancellationToken ct = default) =>
        _db.RestaurantOwners.FirstOrDefaultAsync(o => o.BusinessId == businessId && o.IsActive, ct);

    public Task<RestaurantOwner?> GetOwnerByBusinessIdAnyStateAsync(long businessId, CancellationToken ct = default) =>
        _db.RestaurantOwners.FirstOrDefaultAsync(o => o.BusinessId == businessId, ct);

    public Task<bool> IsOwnerLoginTakenAsync(string login, long excludeBusinessId, CancellationToken ct = default) =>
        _db.RestaurantOwners.AnyAsync(o => o.Login == login && o.BusinessId != excludeBusinessId, ct);

    public async Task<bool> UpdateOwnerDetailsAsync(
        long ownerId, string fullName, string? phoneNumber, decimal subscriptionAmount,
        DateTime paymentPaidAt, int subscriptionMonths, CancellationToken ct = default)
    {
        var owner = await _db.RestaurantOwners.FindAsync(new object[] { ownerId }, ct);
        if (owner is null) return false;

        owner.FullName = fullName;
        owner.PhoneNumber = phoneNumber ?? string.Empty;
        owner.SubscriptionAmount = subscriptionAmount;
        owner.PaymentPaidAt = paymentPaidAt;
        owner.SubscriptionMonths = subscriptionMonths;
        owner.SubscriptionEndsAt = paymentPaidAt.AddMonths(subscriptionMonths);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> UpdateOwnerCredentialsAsync(
        long ownerId, string? newLogin, string? newPasswordHash, CancellationToken ct = default)
    {
        var owner = await _db.RestaurantOwners.FindAsync(new object[] { ownerId }, ct);
        if (owner is null) return false;

        if (!string.IsNullOrWhiteSpace(newLogin)) owner.Login = newLogin;
        if (!string.IsNullOrWhiteSpace(newPasswordHash)) owner.PasswordHash = newPasswordHash;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> UpdateOwnerActiveAsync(long ownerId, bool isActive, CancellationToken ct = default)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            var owner = await _db.RestaurantOwners.FindAsync(new object[] { ownerId }, ct);
            if (owner is null)
            {
                await tx.RollbackAsync(ct);
                return false;
            }

            owner.IsActive = isActive;
            if (!isActive)
                owner.AccessToken = AccessTokens.New();

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return true;
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }
    }

    public async Task<Business> CreateBusinessAsync(Business business, CancellationToken ct = default)
    {
        _db.Businesses.Add(business);
        await _db.SaveChangesAsync(ct);
        return business;
    }

    public Task<Business?> GetBusinessByIdAsync(long businessId, CancellationToken ct = default) =>
        _db.Businesses.FirstOrDefaultAsync(b => b.Id == businessId, ct);

    public Task<List<Business>> GetAllBusinessesAsync(CancellationToken ct = default) =>
        _db.Businesses.OrderBy(b => b.Name).ToListAsync(ct);

    public async Task<bool> UpdateBusinessAsync(
        long businessId, string name, string? address, string? phoneNumber, CancellationToken ct = default)
    {
        var business = await _db.Businesses.FirstOrDefaultAsync(b => b.Id == businessId, ct);
        if (business is null) return false;

        business.Name = name;
        business.Address = address;
        business.PhoneNumber = phoneNumber;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> SetBusinessActiveAsync(long businessId, bool isActive, CancellationToken ct = default)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            var business = await _db.Businesses.FirstOrDefaultAsync(b => b.Id == businessId, ct);
            if (business is null)
            {
                await tx.RollbackAsync(ct);
                return false;
            }

            business.IsActive = isActive;
            if (!isActive)
            {
                var owner = await _db.RestaurantOwners.FirstOrDefaultAsync(o => o.BusinessId == businessId, ct);
                if (owner is not null)
                    owner.AccessToken = AccessTokens.New();
            }

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return true;
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }
    }

    public async Task<Staff> CreateStaffAsync(Staff staff, CancellationToken ct = default)
    {
        _db.StaffMembers.Add(staff);
        await _db.SaveChangesAsync(ct);
        return staff;
    }

    public Task<List<Staff>> GetStaffByBusinessAsync(long businessId, CancellationToken ct = default) =>
        _db.StaffMembers
            .Include(s => s.SalaryHistory)
            .Where(s => s.BusinessId == businessId)
            .OrderBy(s => s.FullName)
            .ToListAsync(ct);

    public Task<Staff?> GetStaffByIdAsync(long staffId, CancellationToken ct = default) =>
        _db.StaffMembers.FirstOrDefaultAsync(s => s.Id == staffId, ct);

    public Task<Staff?> GetStaffByLoginAsync(string login, CancellationToken ct = default) =>
        _db.StaffMembers.FirstOrDefaultAsync(s => s.Login == login, ct);

    public Task<Staff?> GetStaffByTokenAsync(string token, CancellationToken ct = default) =>
        _db.StaffMembers.FirstOrDefaultAsync(s => s.AccessToken == token, ct);

    public async Task<bool> IsStaffLoginTakenAsync(
        string login, long? excludeStaffId = null, CancellationToken ct = default)
    {
        var staffQuery = _db.StaffMembers.Where(s => s.Login == login);
        if (excludeStaffId.HasValue)
            staffQuery = staffQuery.Where(s => s.Id != excludeStaffId.Value);
        return await staffQuery.AnyAsync(ct) ||
               await _db.RestaurantOwners.AnyAsync(o => o.Login == login, ct);
    }

    public async Task<bool> UpdateStaffCredentialsAsync(
        long staffId, string login, string passwordHash, CancellationToken ct = default)
    {
        var staff = await _db.StaffMembers.FindAsync(new object[] { staffId }, ct);
        if (staff is null) return false;
        staff.Login = login;
        staff.PasswordHash = passwordHash;
        staff.AccessToken = AccessTokens.New();
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> UpdateStaffAccessTokenAsync(long staffId, string token, CancellationToken ct = default)
    {
        var staff = await _db.StaffMembers.FindAsync(new object[] { staffId }, ct);
        if (staff is null) return false;
        staff.AccessToken = token;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<bool> UpdateStaffStatusAsync(long staffId, bool isActive, CancellationToken ct = default)
    {
        var staff = await _db.StaffMembers.FindAsync(new object[] { staffId }, ct);
        if (staff is null) return false;
        staff.IsActive = isActive;
        if (!isActive) staff.AccessToken = AccessTokens.New();
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<Staff?> UpdateStaffSalaryAsync(long staffId, decimal newSalary, string? reason, CancellationToken ct = default)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            var staff = await _db.StaffMembers
                .Include(s => s.SalaryHistory)
                .FirstOrDefaultAsync(s => s.Id == staffId, ct);
            if (staff is null)
            {
                await tx.RollbackAsync(ct);
                return null;
            }

            var oldSalary = staff.MonthlySalary;
            staff.MonthlySalary = newSalary;
            staff.SalaryHistory.Add(new SalaryHistory
            {
                StaffId = staff.Id,
                ChangedAt = DateTime.UtcNow,
                OldSalary = oldSalary,
                NewSalary = newSalary,
                Reason = reason,
            });
            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return staff;
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }
    }

    public async Task<Staff?> UpdateStaffActiveAsync(long staffId, bool isActive, DateTime? firedAt, CancellationToken ct = default)
    {
        await using var tx = await _db.Database.BeginTransactionAsync(ct);
        try
        {
            var staff = await _db.StaffMembers.FindAsync(new object[] { staffId }, ct);
            if (staff is null)
            {
                await tx.RollbackAsync(ct);
                return null;
            }

            staff.IsActive = isActive;
            // Faollashtirishda FiredAt tozalanadi, bo'shatishda hozirgi vaqt yoziladi.
            staff.FiredAt = isActive ? null : (firedAt ?? DateTime.UtcNow);
            if (!isActive) staff.AccessToken = AccessTokens.New();

            await _db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return staff;
        }
        catch
        {
            await tx.RollbackAsync(ct);
            throw;
        }
    }

    public async Task<Category> CreateCategoryAsync(Category category, CancellationToken ct = default)
    {
        _db.Categories.Add(category);
        await _db.SaveChangesAsync(ct);
        return category;
    }

    public Task<List<Category>> GetCategoriesByBusinessAsync(long businessId, CancellationToken ct = default) =>
        _db.Categories.Where(c => c.BusinessId == businessId).OrderBy(c => c.SortOrder).ToListAsync(ct);

    public async Task<Product> CreateProductAsync(Product product, CancellationToken ct = default)
    {
        _db.Products.Add(product);
        await _db.SaveChangesAsync(ct);
        return product;
    }

    public Task<Product?> GetProductByIdAsync(long productId, CancellationToken ct = default) =>
        _db.Products.FirstOrDefaultAsync(p => p.Id == productId, ct);

    public async Task<Product?> UpdateProductAsync(Product product, CancellationToken ct = default)
    {
        var existing = await _db.Products.FindAsync(new object[] { product.Id }, ct);
        if (existing is null) return null;

        existing.Name = product.Name;
        existing.Price = product.Price;
        existing.Aliases = product.Aliases;
        existing.IsAvailable = product.IsAvailable;
        existing.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return existing;
    }

    public Task<List<Product>> GetProductsByBusinessAsync(long businessId, CancellationToken ct = default) =>
        _db.Products.Where(p => p.BusinessId == businessId).OrderBy(p => p.Name).ToListAsync(ct);

    public Task<List<Product>> GetLowStockProductsAsync(long businessId, CancellationToken ct = default) =>
        _db.Products
            .Where(p => p.BusinessId == businessId && p.StockQuantity.HasValue && p.StockQuantity <= p.LowStockThreshold)
            .OrderBy(p => p.StockQuantity)
            .ToListAsync(ct);

    public async Task<bool> UpdateStockAsync(long productId, decimal newQuantity, CancellationToken ct = default)
    {
        var product = await _db.Products.FindAsync(new object[] { productId }, ct);
        if (product is null) return false;

        product.StockQuantity = newQuantity;
        product.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<Table> CreateTableAsync(Table table, CancellationToken ct = default)
    {
        _db.Tables.Add(table);
        await _db.SaveChangesAsync(ct);
        return table;
    }

    public Task<List<Table>> GetTablesByBusinessAsync(long businessId, CancellationToken ct = default) =>
        _db.Tables.Where(t => t.BusinessId == businessId).OrderBy(t => t.Name).ToListAsync(ct);

    /// <summary>
    /// Mijozlar uchun ochiq qidiruv: faol bizneslarni nom bo'yicha topadi
    /// (QR/skaner ishlamaganda menyudan restoranni tanlash uchun).
    /// </summary>
    public Task<List<Business>> SearchActiveBusinessesAsync(string? query, CancellationToken ct = default)
    {
        var businesses = _db.Businesses.Where(b => b.IsActive);
        if (!string.IsNullOrWhiteSpace(query))
        {
            var normalized = query.Trim().ToLowerInvariant();
            businesses = businesses.Where(b => b.Name.ToLower().Contains(normalized));
        }
        return businesses.OrderBy(b => b.Name).ToListAsync(ct);
    }

    /// <summary>
    /// Bitta stolni Id bo'yicha oladi (buyurtma oqimida stol shu biznesga
    /// tegishliligini tekshirish uchun ishlatiladi).
    /// </summary>
    public Task<Table?> GetTableByIdAsync(long tableId, CancellationToken ct = default) =>
        _db.Tables.FirstOrDefaultAsync(t => t.Id == tableId, ct);

    public async Task<bool> UpdateTableStatusAsync(long tableId, TableStatus status, CancellationToken ct = default)
    {
        var table = await _db.Tables.FindAsync(new object[] { tableId }, ct);
        if (table is null) return false;

        table.Status = status;
        await _db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>
    /// Shu stolda hozir ochiq (Open/InProgress/Ready) buyurtma bormi — holatni qo'lda
    /// o'zgartirishni bloklash uchun tekshiriladi. Yopilgan/bekor qilingan
    /// buyurtmalar hisobga olinmaydi (ular bo'lsa stolni o'zgartirish mumkin).
    /// </summary>
    public Task<bool> HasOpenOrderForTableAsync(long tableId, CancellationToken ct = default) =>
        _db.Orders.AnyAsync(o => o.TableId == tableId &&
            (o.Status == OrderStatus.Open || o.Status == OrderStatus.InProgress || o.Status == OrderStatus.Ready), ct);
}
