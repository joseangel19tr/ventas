import secrets
import uuid
from decimal import Decimal

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from .models import Sale


def venta(uuid_, **over):
    base = {
        "client_uuid": uuid_,
        "cliente": "Público General",
        "manga": "Corta",
        "estilo": "Lisa",
        "talla": "38",
        "cantidad": 2,
        "precio_unitario": "150.00",
        "total": "300.00",
        "metodo_pago": "Efectivo",
        "estado": "activa",
        "corte_hecho": False,
        "fecha": timezone.now(),
        "client_updated_at": timezone.now(),
    }
    base.update(over)
    return base


class SyncTests(APITestCase):
    def setUp(self):
        user = User.objects.create_user("vendedor", password=secrets.token_urlsafe(24))
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_sync_crea_y_es_idempotente(self):
        u = uuid.uuid4()
        body = {"device_id": "iphone-jose", "sales": [venta(u)]}
        r1 = self.client.post("/api/sync/", body, format="json")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.data["accepted"], [str(u)])
        self.assertEqual(Sale.objects.count(), 1)
        # Mandarlo otra vez, sin client_updated_at más nuevo, no duplica.
        r2 = self.client.post("/api/sync/", body, format="json")
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(Sale.objects.count(), 1)

    def test_total_invalido_se_rechaza(self):
        u = uuid.uuid4()
        r = self.client.post("/api/sync/", {"sales": [venta(u, total="999.00")]}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.data["errors"]), 1)
        self.assertEqual(Sale.objects.count(), 0)

    def test_anular_y_restaurar(self):
        u = uuid.uuid4()
        self.client.post("/api/sync/", {"sales": [venta(u)]}, format="json")
        r = self.client.patch(f"/api/sales/{u}/anular/", {"motivo_anulacion": "Devolución"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["estado"], "anulada")
        r2 = self.client.patch(f"/api/sales/{u}/restaurar/", {}, format="json")
        self.assertEqual(r2.data["estado"], "activa")
        self.assertIsNone(r2.data["motivo_anulacion"])

    def test_analytics_solo_activas(self):
        self.client.post("/api/sync/", {"sales": [
            venta(uuid.uuid4()),
            venta(uuid.uuid4(), estado="anulada", motivo_anulacion="Otro"),
        ]}, format="json")
        r = self.client.get("/api/analytics/summary/?rango=hoy")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["ventas"], 1)
        self.assertEqual(Decimal(r.data["ingresos"]), Decimal("300.00"))
        self.assertEqual(r.data["piezas"], 2)


class KpiYPullTests(APITestCase):
    def setUp(self):
        user = User.objects.create_user("vendedor2", password=secrets.token_urlsafe(24))
        token = Token.objects.create(user=user)
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token.key}")

    def test_kpi_jornada_compara_contra_jornada_pasada_con_porcentaje(self):
        from datetime import timedelta
        hoy = timezone.now()
        pasada = hoy - timedelta(days=7)
        self.client.post("/api/sync/", {"sales": [
            venta(uuid.uuid4(), fecha=pasada, client_updated_at=pasada),
            venta(uuid.uuid4(), fecha=hoy, client_updated_at=hoy,
                  cantidad=3, total="450.00"),
        ]}, format="json")
        r = self.client.get("/api/analytics/kpis/?vista=jornada")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["actual"]["ventas_dinero"], "450.00")
        self.assertEqual(r.data["comparacion_ventas"]["porcentaje"], 50.0)
        self.assertEqual(r.data["actual"]["efectivo_porcentaje"], 100.0)

    def test_kpi_primera_jornada_sin_porcentaje_infinito(self):
        self.client.post("/api/sync/", {"sales": [venta(uuid.uuid4())]}, format="json")
        r = self.client.get("/api/analytics/kpis/?vista=jornada")
        self.assertIsNone(r.data["anterior"])
        self.assertIsNone(r.data["comparacion_ventas"]["porcentaje"])

    def test_unitalla_y_pull_para_telefono_nuevo(self):
        u = uuid.uuid4()
        r = self.client.post("/api/sync/", {"sales": [
            venta(u, talla="Unitalla", estado="anulada", motivo_anulacion="Otro"),
        ]}, format="json")
        self.assertEqual(r.data["accepted"], [str(u)])
        pull = self.client.get("/api/sync/pull/")
        self.assertEqual(len(pull.data["sales"]), 1)
        self.assertEqual(pull.data["sales"][0]["estado"], "anulada")
