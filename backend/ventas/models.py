"""Modelos v3, espejo fiel de la venta v2.

Sin folio, sin descuento. La fecha visible es `fecha` (la que genera el
teléfono, igual que v2). `updated_at` es interno, solo para sync, y no se
muestra en la UI.
"""
import uuid
from decimal import Decimal

from django.db import models


class Sale(models.Model):
    MANGA_CHOICES = [("Corta", "Corta"), ("Larga", "Larga")]
    ESTILO_CHOICES = [("Lisa", "Lisa"), ("Combinada", "Combinada")]
    TALLA_CHOICES = [
        ("34", "34"), ("36", "36"), ("38", "38"),
        ("40", "40"), ("XL", "XL"), ("XG", "XG"), ("Unitalla", "Unitalla"),
    ]
    METODO_CHOICES = [
        ("Efectivo", "Efectivo"),
        ("Transferencia", "Transferencia"),
        ("Tarjeta", "Tarjeta"),
    ]
    ESTADO_CHOICES = [("activa", "activa"), ("anulada", "anulada")]
    MOTIVO_CHOICES = [
        ("Error de cobro", "Error de cobro"),
        ("Error de producto", "Error de producto"),
        ("Devolución", "Devolución"),
        ("Venta duplicada", "Venta duplicada"),
        ("Otro", "Otro"),
    ]

    # Clave primaria = UUID del cliente. Idempotencia del sync.
    client_uuid = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    legacy_id = models.BigIntegerField(null=True, blank=True, db_index=True)
    cliente = models.CharField(max_length=120, default="Público General")
    manga = models.CharField(max_length=10, choices=MANGA_CHOICES)
    estilo = models.CharField(max_length=12, choices=ESTILO_CHOICES)
    talla = models.CharField(max_length=10, choices=TALLA_CHOICES)
    cantidad = models.PositiveIntegerField()
    precio_unitario = models.DecimalField(max_digits=10, decimal_places=2)
    total = models.DecimalField(max_digits=10, decimal_places=2)
    metodo_pago = models.CharField(max_length=15, choices=METODO_CHOICES, default="Efectivo")
    estado = models.CharField(max_length=10, choices=ESTADO_CHOICES, default="activa")
    motivo_anulacion = models.CharField(
        max_length=30, choices=MOTIVO_CHOICES, null=True, blank=True
    )
    corte_hecho = models.BooleanField(default=False)
    # Fecha original de la venta (viene del teléfono).
    fecha = models.DateTimeField()
    # Internos para sync. No mostrar en UI.
    client_updated_at = models.DateTimeField(null=True, blank=True)
    device_id = models.CharField(max_length=120, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-fecha"]

    def __str__(self):
        return f"{self.cliente} — {self.cantidad}x {self.manga} {self.estilo} T.{self.talla} ${self.total}"

    def clean(self):
        from django.core.exceptions import ValidationError

        if self.cantidad < 1:
            raise ValidationError("cantidad debe ser >= 1")
        esperado = (Decimal(self.precio_unitario) * self.cantidad).quantize(Decimal("0.01"))
        if Decimal(self.total) != esperado:
            raise ValidationError(
                f"total debe ser cantidad x precio_unitario: {esperado}, llegó {self.total}"
            )
        if self.estado == "anulada" and not self.motivo_anulacion:
            raise ValidationError("una venta anulada necesita motivo_anulacion")


class ClientPrice(models.Model):
    """Memoria de precio por cliente: clientesGuardados en v2.
    llave en v2: manga + (Normal|XL|XG). Aquí se guarda descompuesta.
    """

    cliente = models.CharField(max_length=120)
    manga = models.CharField(max_length=10, choices=Sale.MANGA_CHOICES)
    talla_categoria = models.CharField(max_length=10)  # Normal, XL, XG
    precio_unitario = models.DecimalField(max_digits=10, decimal_places=2)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = [("cliente", "manga", "talla_categoria")]
        ordering = ["cliente", "manga", "talla_categoria"]

    def __str__(self):
        return f"{self.cliente} {self.manga}_{self.talla_categoria} ${self.precio_unitario}"
