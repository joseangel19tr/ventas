from collections import Counter, defaultdict
from decimal import Decimal

from django.db.models import Sum
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .models import ClientPrice, Sale
from .serializers import ClientPriceSerializer, SaleSerializer, SyncSaleSerializer


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    return Response({"ok": True})


class SaleViewSet(viewsets.ModelViewSet):
    queryset = Sale.objects.all()
    serializer_class = SaleSerializer
    permission_classes = [IsAuthenticated]
    lookup_field = "client_uuid"

    def get_queryset(self):
        qs = super().get_queryset()
        estado = self.request.query_params.get("estado")
        pago = self.request.query_params.get("metodo_pago")
        corte = self.request.query_params.get("corte_hecho")
        q = self.request.query_params.get("q")
        if estado:
            qs = qs.filter(estado=estado)
        if pago:
            qs = qs.filter(metodo_pago=pago)
        if corte in ("true", "false"):
            qs = qs.filter(corte_hecho=(corte == "true"))
        if q:
            qs = qs.filter(cliente__icontains=q)
        return qs

    @action(detail=True, methods=["patch"])
    def anular(self, request, client_uuid=None):
        sale = self.get_object()
        motivo = request.data.get("motivo_anulacion")
        if not motivo:
            return Response({"detail": "motivo_anulacion es obligatorio"},
                            status=status.HTTP_400_BAD_REQUEST)
        sale.estado = "anulada"
        sale.motivo_anulacion = motivo
        sale.save()
        return Response(SaleSerializer(sale).data)

    @action(detail=True, methods=["patch"])
    def restaurar(self, request, client_uuid=None):
        sale = self.get_object()
        sale.estado = "activa"
        sale.motivo_anulacion = None
        sale.save()
        return Response(SaleSerializer(sale).data)


class ClientPriceViewSet(viewsets.ModelViewSet):
    queryset = ClientPrice.objects.all()
    serializer_class = ClientPriceSerializer
    permission_classes = [IsAuthenticated]


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def sync_sales(request):
    """Upsert en lote, idempotente por client_uuid.

    Body: {"device_id": "iphone-jose", "sales": [ {...venta...}, ... ]}
    Regla: gana la versión con client_updated_at más reciente.
    Si no viene client_updated_at, se trata como nueva si no existe, y como
    ya-sincronizada si existe (no se pisa).
    """
    sales = request.data.get("sales", [])
    device_id = request.data.get("device_id") or ""
    if not isinstance(sales, list):
        return Response({"detail": "sales debe ser una lista"},
                        status=status.HTTP_400_BAD_REQUEST)
    if len(sales) > 1000:
        return Response({"detail": "maximo 1000 ventas por envio"},
                        status=status.HTTP_400_BAD_REQUEST)

    accepted, conflicts, errors = [], [], []
    for item in sales:
        if not isinstance(item, dict):
            errors.append({"client_uuid": None, "errors": "cada venta debe ser un objeto"})
            continue
        ser = SyncSaleSerializer(data={**item, "device_id": device_id or item.get("device_id")})
        if not ser.is_valid():
            errors.append({"client_uuid": item.get("client_uuid"), "errors": ser.errors})
            continue
        data = ser.validated_data
        uuid_ = data["client_uuid"]
        existing = Sale.objects.filter(client_uuid=uuid_).first()
        incoming_ts = data.get("client_updated_at")
        if existing is None:
            Sale.objects.create(**data)
            accepted.append(str(uuid_))
        else:
            # Last-write-wins solo si el entrante es más nuevo.
            # Mismo timestamp = mismo envío reintentado -> ya sincronizado, no es conflicto.
            if incoming_ts and existing.client_updated_at and incoming_ts < existing.client_updated_at:
                conflicts.append({"client_uuid": str(uuid_), "server": SaleSerializer(existing).data})
            elif incoming_ts and existing.client_updated_at and incoming_ts == existing.client_updated_at:
                accepted.append(str(uuid_))
            else:
                for k, v in data.items():
                    if k != "client_uuid":
                        setattr(existing, k, v)
                existing.save()
                accepted.append(str(uuid_))
    return Response({
        "accepted": accepted,
        "conflicts": conflicts,
        "errors": errors,
        "server_time": timezone.now(),
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def analytics_summary(request):
    """Misma lógica que Analítica v2: solo ventas activas."""
    rango = request.query_params.get("rango", "hoy")
    # Fecha local México, no UTC: v2 guarda fecha en ISO y los filtros de
    # "hoy" en el teléfono usan el día local. Usar rangos con zona horaria.
    from datetime import datetime, time as dtime

    hoy_local = timezone.localdate()
    inicio_hoy = timezone.make_aware(datetime.combine(hoy_local, dtime.min))
    fin_hoy = timezone.make_aware(datetime.combine(hoy_local, dtime.max))
    qs = Sale.objects.filter(estado="activa")
    if rango == "hoy":
        qs = qs.filter(fecha__gte=inicio_hoy, fecha__lte=fin_hoy)
    elif rango == "semana":
        inicio = inicio_hoy - timezone.timedelta(days=6)
        qs = qs.filter(fecha__gte=inicio, fecha__lte=fin_hoy)
    elif rango == "mes":
        qs = qs.filter(fecha__year=hoy_local.year, fecha__month=hoy_local.month)

    total = qs.aggregate(s=Sum("total"))["s"] or Decimal("0")
    piezas = qs.aggregate(s=Sum("cantidad"))["s"] or 0
    n = qs.count()
    ticket = (total / n).quantize(Decimal("0.01")) if n else Decimal("0")

    por_producto = Counter()
    por_cliente = defaultdict(Decimal)
    por_pago = defaultdict(Decimal)
    for s in qs:
        por_producto[f"{s.manga} {s.estilo} T.{s.talla}"] += s.cantidad
        por_cliente[s.cliente] += s.total
        por_pago[s.metodo_pago] += s.total

    mejor_prod = por_producto.most_common(1)[0] if por_producto else None
    mejor_cli = max(por_cliente.items(), key=lambda kv: kv[1]) if por_cliente else None
    return Response({
        "rango": rango,
        "ingresos": str(total),
        "piezas": piezas,
        "ventas": n,
        "ticket_promedio": str(ticket),
        "mejor_producto": {"producto": mejor_prod[0], "piezas": mejor_prod[1]} if mejor_prod else None,
        "mejor_cliente": {"cliente": mejor_cli[0], "total": str(mejor_cli[1])} if mejor_cli else None,
        "por_pago": {k: str(v) for k, v in por_pago.items()},
    })


def _resumen(ventas):
    """Resumen simple de una lista de ventas activas. Sin capturar nada extra."""
    total = sum((v.total for v in ventas), Decimal("0"))
    piezas = sum(v.cantidad for v in ventas)
    n = len(ventas)
    por_producto = Counter()
    por_talla = Counter()
    por_pago = defaultdict(Decimal)
    manga = Counter()
    estilo = Counter()
    for v in ventas:
        por_producto[f"{v.manga} {v.estilo} T.{v.talla}"] += v.cantidad
        por_talla[v.talla] += v.cantidad
        por_pago[v.metodo_pago] += v.total
        manga[v.manga] += v.cantidad
        estilo[v.estilo] += v.cantidad
    def pct(parte, todo):
        return round(float(parte) * 100 / float(todo), 1) if todo else None
    mas = por_producto.most_common(1)[0] if por_producto else None
    talla = por_talla.most_common(1)[0] if por_talla else None
    efectivo = por_pago.get("Efectivo", Decimal("0"))
    otros = total - efectivo
    return {
        "ventas_dinero": str(total),
        "numero_ventas": n,
        "piezas": piezas,
        "gasto_promedio": str((total / n).quantize(Decimal("0.01"))) if n else "0",
        "mas_vendido": {"producto": mas[0], "piezas": mas[1], "porcentaje": pct(mas[1], piezas)} if mas else None,
        "talla_mas_vendida": {"talla": talla[0], "piezas": talla[1], "porcentaje": pct(talla[1], piezas)} if talla else None,
        "efectivo": str(efectivo),
        "efectivo_porcentaje": pct(efectivo, total),
        "transferencia_tarjeta": str(otros),
        "transferencia_tarjeta_porcentaje": pct(otros, total),
        "manga_corta_porcentaje": pct(manga.get("Corta", 0), piezas),
        "manga_larga_porcentaje": pct(manga.get("Larga", 0), piezas),
        "lisa_porcentaje": pct(estilo.get("Lisa", 0), piezas),
        "combinada_porcentaje": pct(estilo.get("Combinada", 0), piezas),
    }


def _comparar(actual, anterior):
    """Diferencia y porcentaje. Porcentaje None si no hay base de comparacion:
    primera jornada o anterior en cero. Nunca infinito ni NaN."""
    actual = Decimal(str(actual))
    anterior = Decimal(str(anterior)) if anterior is not None else None
    if anterior is None:
        return {"diferencia": None, "porcentaje": None, "texto": "Sin comparacion todavia"}
    diferencia = actual - anterior
    if anterior == 0:
        return {"diferencia": str(diferencia), "porcentaje": None,
                "texto": "Antes no hubo ventas" if actual else "Sin ventas en ninguno"}
    porcentaje = round(float(diferencia) * 100 / float(anterior), 1)
    return {"diferencia": str(diferencia), "porcentaje": porcentaje,
            "texto": f"{porcentaje:+.1f}% vs anterior"}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def sync_pull(request):
    """Bajar cambios para actualizar el telefono solo.

    GET /api/sync/pull/?since=2026-12-01T00:00:00-06:00
    Sin since devuelve todo el historial, incluidas anuladas, para que un
    telefono nuevo reconstruya caja, historial y KPIs. La fusion en el
    telefono es por client_uuid, gana client_updated_at mas reciente.
    """
    qs = Sale.objects.all().order_by("updated_at")
    since = request.query_params.get("since")
    if since:
        from django.utils.dateparse import parse_datetime
        dt = parse_datetime(since)
        if dt is None:
            return Response({"detail": "since debe ser fecha ISO"}, status=status.HTTP_400_BAD_REQUEST)
        if timezone.is_naive(dt):
            dt = timezone.make_aware(dt)
        qs = qs.filter(updated_at__gt=dt)
    return Response({
        "sales": SaleSerializer(qs, many=True).data,
        "server_time": timezone.now(),
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def analytics_kpis(request):
    """KPIs de micronegocio que vende 1 jornada por semana.

    vista=jornada: ultima jornada con ventas contra la jornada anterior.
    vista=mes: este mes contra el mes pasado, comparando promedio por
    jornada (un mes puede tener 5 jornadas y otro 4; total contra total
    engana). Solo ventas activas.
    """
    vista = request.query_params.get("vista", "jornada")
    activas = list(Sale.objects.filter(estado="activa").order_by("fecha"))
    # Agrupar por jornada = dia local de la venta.
    por_jornada = defaultdict(list)
    for v in activas:
        por_jornada[timezone.localtime(v.fecha).date()].append(v)
    jornadas = sorted(por_jornada.keys())

    if vista == "mes":
        hoy = timezone.localdate()
        def ventas_mes(anio, mes):
            return [v for v in activas
                    if timezone.localtime(v.fecha).year == anio
                    and timezone.localtime(v.fecha).month == mes]
        def jornadas_mes(anio, mes):
            return [d for d in jornadas if d.year == anio and d.month == mes]
        actual_ventas = ventas_mes(hoy.year, hoy.month)
        anio_ant, mes_ant = (hoy.year - 1, 12) if hoy.month == 1 else (hoy.year, hoy.month - 1)
        anterior_ventas = ventas_mes(anio_ant, mes_ant)
        n_jornadas = len(jornadas_mes(hoy.year, hoy.month))
        n_jornadas_ant = len(jornadas_mes(anio_ant, mes_ant))
        actual = _resumen(actual_ventas)
        anterior = _resumen(anterior_ventas) if anterior_ventas else None
        prom = Decimal(actual["ventas_dinero"]) / n_jornadas if n_jornadas else Decimal("0")
        prom_ant = (Decimal(anterior["ventas_dinero"]) / n_jornadas_ant
                    if anterior and n_jornadas_ant else None)
        return Response({
            "vista": "mes",
            "actual": actual, "anterior": anterior,
            "jornadas_actual": n_jornadas, "jornadas_anterior": n_jornadas_ant,
            "promedio_por_jornada": str(prom.quantize(Decimal("0.01"))),
            "promedio_por_jornada_anterior": str(prom_ant.quantize(Decimal("0.01"))) if prom_ant is not None else None,
            "comparacion_ventas": _comparar(prom, prom_ant),
            "comparacion_piezas": _comparar(
                Decimal(actual["piezas"]) / n_jornadas if n_jornadas else 0,
                Decimal(anterior["piezas"]) / n_jornadas_ant if anterior and n_jornadas_ant else None),
            "comparacion_numero_ventas": _comparar(
                Decimal(actual["numero_ventas"]) / n_jornadas if n_jornadas else 0,
                Decimal(anterior["numero_ventas"]) / n_jornadas_ant if anterior and n_jornadas_ant else None),
            "comparacion_gasto_promedio": _comparar(
                actual["gasto_promedio"], anterior["gasto_promedio"] if anterior else None),
        })

    # vista=jornada (default)
    if not jornadas:
        return Response({"vista": "jornada", "actual": _resumen([]), "anterior": None,
                         "fecha_actual": None, "fecha_anterior": None,
                         "comparacion_ventas": _comparar(0, None)})
    fecha_actual = jornadas[-1]
    fecha_anterior = jornadas[-2] if len(jornadas) > 1 else None
    actual = _resumen(por_jornada[fecha_actual])
    anterior = _resumen(por_jornada[fecha_anterior]) if fecha_anterior else None
    return Response({
        "vista": "jornada",
        "fecha_actual": fecha_actual, "fecha_anterior": fecha_anterior,
        "actual": actual, "anterior": anterior,
        "comparacion_ventas": _comparar(actual["ventas_dinero"], anterior["ventas_dinero"] if anterior else None),
        "comparacion_piezas": _comparar(actual["piezas"], anterior["piezas"] if anterior else None),
        "comparacion_numero_ventas": _comparar(actual["numero_ventas"], anterior["numero_ventas"] if anterior else None),
        "comparacion_gasto_promedio": _comparar(actual["gasto_promedio"], anterior["gasto_promedio"] if anterior else None),
    })
