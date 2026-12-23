from rest_framework import serializers

from .models import ClientPrice, Sale


class SaleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Sale
        fields = [
            "client_uuid", "legacy_id", "cliente", "manga", "estilo", "talla",
            "cantidad", "precio_unitario", "total", "metodo_pago", "estado",
            "motivo_anulacion", "corte_hecho", "fecha", "client_updated_at",
            "device_id", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, data):
        from decimal import Decimal

        cantidad = data.get("cantidad")
        precio = data.get("precio_unitario")
        total = data.get("total")
        if cantidad is not None and precio is not None and total is not None:
            esperado = (Decimal(precio) * cantidad).quantize(Decimal("0.01"))
            if Decimal(total) != esperado:
                raise serializers.ValidationError(
                    f"total debe ser cantidad x precio_unitario: {esperado}"
                )
        if data.get("estado") == "anulada" and not data.get("motivo_anulacion"):
            raise serializers.ValidationError("una venta anulada necesita motivo_anulacion")
        return data


class SyncSaleSerializer(serializers.ModelSerializer):
    """Lo que manda el teléfono. client_uuid es la clave de idempotencia."""

    # Explícito: el UUID viene del teléfono, no lo genera el servidor.
    client_uuid = serializers.UUIDField()

    class Meta:
        model = Sale
        fields = [
            "client_uuid", "legacy_id", "cliente", "manga", "estilo", "talla",
            "cantidad", "precio_unitario", "total", "metodo_pago", "estado",
            "motivo_anulacion", "corte_hecho", "fecha", "client_updated_at",
            "device_id",
        ]

    def validate(self, data):
        from decimal import Decimal

        cantidad = data.get("cantidad")
        precio = data.get("precio_unitario")
        total = data.get("total")
        if cantidad is not None and precio is not None and total is not None:
            esperado = (Decimal(precio) * cantidad).quantize(Decimal("0.01"))
            if Decimal(total) != esperado:
                raise serializers.ValidationError(
                    f"total debe ser cantidad x precio_unitario: {esperado}"
                )
        if data.get("estado") == "anulada" and not data.get("motivo_anulacion"):
            raise serializers.ValidationError("una venta anulada necesita motivo_anulacion")
        return data


class ClientPriceSerializer(serializers.ModelSerializer):
    class Meta:
        model = ClientPrice
        fields = ["id", "cliente", "manga", "talla_categoria", "precio_unitario", "updated_at"]
