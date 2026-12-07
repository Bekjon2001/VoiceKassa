using VoiceKassa.Domain.Entities;
using VoiceKassa.Domain.Enums;

namespace VoiceKassa.Application.Interfaces;

/// <summary>Buyurtma/savdo oqimi: Order, OrderItem, InventoryTransaction.</summary>
public interface IOrderRepository
{
    Task<Order> AddAsync(Order order, CancellationToken ct = default);
    Task<Order?> GetByIdAsync(long orderId, CancellationToken ct = default);

    /// <summary>Restoran oqimi: shu stolda hozir ochiq (yopilmagan) buyurtma bormi.</summary>
    Task<Order?> GetOpenOrderByTableAsync(long tableId, CancellationToken ct = default);

    /// <summary>Oshxona uchun: biznesdagi ochiq (Open/InProgress/Ready) buyurtmalar
    /// — tarkibi va stol nomi bilan.</summary>
    Task<List<Order>> GetOpenByBusinessAsync(long businessId, CancellationToken ct = default);

    /// <summary>ID bo'yicha mahsulot (menyudan tanlangan itemlar uchun).</summary>
    Task<Product?> GetProductByIdAsync(long productId, CancellationToken ct = default);

    /// <summary>Savdolarni buyurtma yopilgan vaqt bo'yicha UTC oraliqda oladi.</summary>
    Task<List<Order>> GetByBusinessAndRangeAsync(
        long businessId, DateTime fromUtc, DateTime toUtc, CancellationToken ct = default);

    Task<bool> UpdateOrderStatusAsync(long orderId, OrderStatus status, DateTime? closedAt, PaymentType? paymentType, CancellationToken ct = default);

    Task SaveChangesAsync(CancellationToken ct = default);

    /// <summary>Ovozdan tanilgan mahsulot nomini bazadagi Product/Aliases bilan moslashtiradi.</summary>
    Task<Product?> FindProductByNameAsync(long businessId, string spokenName, CancellationToken ct = default);

    Task DecrementStockAsync(long productId, decimal quantity, CancellationToken ct = default);

    Task AddInventoryTransactionAsync(InventoryTransaction transaction, CancellationToken ct = default);

    /// <summary>Buyurtma + ombor + stol holati bitta tranzaksiyada.</summary>
    Task<Order> SaveOrderWithStockAsync(
        Order order,
        IReadOnlyList<(long ProductId, decimal Quantity)> stockDecrements,
        IReadOnlyList<InventoryTransaction> inventory,
        long? occupyTableId,
        CancellationToken ct = default);

    /// <summary>Faol buyurtmani yopadi; ombor va stol holati bitta tranzaksiyada yangilanadi.</summary>
    Task<(bool Success, string? Error, Order? Order)> CloseAtomicallyAsync(
        long orderId,
        PaymentType paymentType,
        CancellationToken ct = default,
        OrderStatus? requiredStatus = null);

    /// <summary>Oshxona: butun ochiq buyurtmani bekor qiladi (Cancelled), omborni
    /// qaytaradi va stolni bo'shatadi — hammasi bitta tranzaksiyada.</summary>
    Task<(bool Success, string? Error, Order? Order)> CancelAtomicallyAsync(
        long orderId, string? reason, CancellationToken ct = default);

    /// <summary>Oshxona: buyurtmadagi bitta qatorni o'chiradi (taom tugadi va h.k.).
    /// Ombor qaytariladi, jami qayta hisoblanadi. Oxirgi qator o'chsa — buyurtma
    /// bekor qilinadi va stol bo'shatiladi.</summary>
    Task<(bool Success, string? Error, Order? Order)> RemoveItemAtomicallyAsync(
        long orderId, long orderItemId, CancellationToken ct = default);
}
