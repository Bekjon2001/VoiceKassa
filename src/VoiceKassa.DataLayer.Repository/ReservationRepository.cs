using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;
using VoiceKassa.Application.Interfaces;
using VoiceKassa.DataLayer;
using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;

namespace VoiceKassa.DataLayer.Repository;

public class ReservationRepository : IReservationRepository
{
    private readonly AppDbContext _db;

    public ReservationRepository(AppDbContext db) => _db = db;

    public async Task<Reservation> AddAsync(Reservation reservation, CancellationToken ct = default)
    {
        _db.Reservations.Add(reservation);
        await _db.SaveChangesAsync(ct);
        return reservation;
    }

    public Task<Reservation?> GetByIdAsync(long reservationId, CancellationToken ct = default) =>
        _db.Reservations.FirstOrDefaultAsync(r => r.Id == reservationId, ct);

    public Task<Reservation?> GetByCodeAsync(string code, CancellationToken ct = default) =>
        _db.Reservations.FirstOrDefaultAsync(r => r.Code == code, ct);

    public async Task<Reservation?> GetBySessionTokenAsync(string sessionToken, CancellationToken ct = default)
    {
        var reservation = await GetByOwnerSessionTokenAsync(sessionToken, ct);
        if (reservation is not null) return reservation;

        var tokenHash = HashTableGuestToken(sessionToken);
        return await _db.TableGuests
            .Where(guest => guest.TokenHash == tokenHash && guest.RevokedAt == null)
            .Select(guest => guest.Reservation)
            .FirstOrDefaultAsync(ct);
    }

    public Task<Reservation?> GetByOwnerSessionTokenAsync(
        string sessionToken, CancellationToken ct = default) =>
        _db.Reservations.FirstOrDefaultAsync(r => r.SessionToken == sessionToken, ct);

    public async Task<TelegramLinkToken> AddTelegramLinkTokenAsync(
        TelegramLinkToken token, CancellationToken ct = default)
    {
        _db.TelegramLinkTokens.Add(token);
        await _db.SaveChangesAsync(ct);
        return token;
    }

    public async Task<Reservation?> LinkTelegramChatAsync(
        string tokenHash, long chatId, DateTime nowUtc, CancellationToken ct = default)
    {
        await using var transaction = await _db.Database.BeginTransactionAsync(ct);
        var link = await _db.TelegramLinkTokens
            .Include(x => x.Reservation)
            .ThenInclude(x => x!.Table)
            .FirstOrDefaultAsync(x =>
                x.TokenHash == tokenHash &&
                x.Purpose == "link" &&
                x.UsedAt == null &&
                x.ExpiresAt > nowUtc &&
                x.Reservation!.Status != ReservationStatus.Closed &&
                x.Reservation.Status != ReservationStatus.Cancelled, ct);
        if (link?.Reservation is null) return null;

        var claimed = await _db.TelegramLinkTokens
            .Where(x =>
                x.Id == link.Id &&
                x.UsedAt == null &&
                x.ExpiresAt > nowUtc &&
                x.Reservation!.Status != ReservationStatus.Closed &&
                x.Reservation.Status != ReservationStatus.Cancelled)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.UsedAt, nowUtc), ct);
        if (claimed != 1) return null;

        link.Reservation.TelegramChatId = chatId;
        await _db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return link.Reservation;
    }

    public async Task<Reservation?> RecoverTelegramSessionAsync(
        string tokenHash, string newSessionToken, DateTime nowUtc, CancellationToken ct = default)
    {
        await using var transaction = await _db.Database.BeginTransactionAsync(ct);
        var link = await _db.TelegramLinkTokens
            .Include(x => x.Reservation)
            .ThenInclude(x => x!.Table)
            .FirstOrDefaultAsync(x =>
                x.TokenHash == tokenHash &&
                x.Purpose == "recover" &&
                x.UsedAt == null &&
                x.ExpiresAt > nowUtc &&
                x.Reservation!.Status != ReservationStatus.Closed &&
                x.Reservation.Status != ReservationStatus.Cancelled, ct);
        if (link?.Reservation is null) return null;

        var claimed = await _db.TelegramLinkTokens
            .Where(x =>
                x.Id == link.Id &&
                x.UsedAt == null &&
                x.ExpiresAt > nowUtc &&
                x.Reservation!.Status != ReservationStatus.Closed &&
                x.Reservation.Status != ReservationStatus.Cancelled)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.UsedAt, nowUtc), ct);
        if (claimed != 1) return null;

        link.Reservation.SessionToken = newSessionToken;
        await _db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return link.Reservation;
    }

    public Task<Reservation?> GetActiveByTelegramChatIdAsync(long chatId, CancellationToken ct = default) =>
        _db.Reservations
            .Include(r => r.Table)
            .Where(r =>
                r.TelegramChatId == chatId &&
                r.Status != ReservationStatus.Closed &&
                r.Status != ReservationStatus.Cancelled)
            .OrderByDescending(r => r.CreatedAt)
            .FirstOrDefaultAsync(ct);

    public async Task RevokeUnusedTelegramTokensAsync(
        long reservationId, DateTime usedAtUtc, CancellationToken ct = default)
    {
        await _db.TelegramLinkTokens
            .Where(x => x.ReservationId == reservationId && x.UsedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.UsedAt, usedAtUtc), ct);
    }

    public Task<bool> HasActiveTableGuestsAsync(long reservationId, CancellationToken ct = default) =>
        _db.TableGuests.AnyAsync(x => x.ReservationId == reservationId && x.RevokedAt == null, ct);

    public async Task<bool> RevokeTableGuestTokenAsync(
        string sessionToken, DateTime revokedAtUtc, CancellationToken ct = default)
    {
        var tokenHash = HashTableGuestToken(sessionToken);
        var updatedCount = await _db.TableGuests
            .Where(x => x.TokenHash == tokenHash && x.RevokedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.RevokedAt, revokedAtUtc), ct);
        return updatedCount > 0;
    }

    public async Task RevokeActiveTableGuestsAsync(
        long reservationId, DateTime revokedAtUtc, CancellationToken ct = default)
    {
        await _db.TableGuests
            .Where(x => x.ReservationId == reservationId && x.RevokedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.RevokedAt, revokedAtUtc), ct);
    }

    private static string HashTableGuestToken(string sessionToken) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sessionToken)));

    public Task<bool> HasActiveForTableOnDateAsync(long tableId, DateTime bookingDate, CancellationToken ct = default) =>
        _db.Reservations.AnyAsync(r =>
            r.TableId == tableId &&
            r.BookingDate == bookingDate &&
            (r.Status == ReservationStatus.Waiting || r.Status == ReservationStatus.Arrived), ct);

    public async Task<bool> IsTableFreeAsync(long tableId, DateTime bookingDate, CancellationToken ct = default)
    {
        var staleCustomerArrivalCutoffUtc = DateTime.UtcNow.AddMinutes(-30);
        var hasActiveReservation = await _db.Reservations.AnyAsync(r =>
            r.TableId == tableId &&
            r.BookingDate == bookingDate &&
            (r.Status == ReservationStatus.Waiting ||
             (r.Status == ReservationStatus.Arrived &&
              (r.StartTime != null ||
               r.CustomerName != null ||
               r.CustomerPhone != null ||
               r.CreatedAt > staleCustomerArrivalCutoffUtc))), ct);
        if (hasActiveReservation) return false;

        // Ochiq buyurtma ham stolni band qiladi — walk-in'da ham tekshiriladi.
        var hasOpenOrder = await _db.Orders.AnyAsync(o =>
            o.TableId == tableId &&
            (o.Status == OrderStatus.Open || o.Status == OrderStatus.InProgress || o.Status == OrderStatus.Ready), ct);
        return !hasOpenOrder;
    }

    public Task<List<Reservation>> GetByTableAndDateAsync(long tableId, DateTime bookingDate, CancellationToken ct = default) =>
        _db.Reservations
            .Include(r => r.Table)
            .Where(r => r.TableId == tableId && r.BookingDate == bookingDate)
            .OrderBy(r => r.StartTime)
            .ThenBy(r => r.Id)
            .ToListAsync(ct);

    public Task<List<Reservation>> GetByBusinessAsync(long businessId, DateTime? bookingDate, CancellationToken ct = default)
    {
        var query = _db.Reservations
            .Include(r => r.Table)
            .Where(r => r.BusinessId == businessId);

        if (bookingDate.HasValue)
            query = query.Where(r => r.BookingDate == bookingDate.Value);

        return query
            .OrderByDescending(r => r.BookingDate)
            .ThenBy(r => r.TableId)
            .ToListAsync(ct);
    }

    public Task SaveChangesAsync(CancellationToken ct = default) => _db.SaveChangesAsync(ct);
}