from django.contrib import admin

from .models import ClientPrice, Sale


@admin.register(Sale)
class SaleAdmin(admin.ModelAdmin):
    list_display = ("cliente", "manga", "estilo", "talla", "cantidad", "total", "metodo_pago", "estado", "corte_hecho", "fecha")
    list_filter = ("estado", "metodo_pago", "manga", "estilo", "corte_hecho")
    search_fields = ("cliente", "client_uuid")


@admin.register(ClientPrice)
class ClientPriceAdmin(admin.ModelAdmin):
    list_display = ("cliente", "manga", "talla_categoria", "precio_unitario")
    search_fields = ("cliente",)
