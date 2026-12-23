# Backend v3 — POS J&J (Django REST)

## Setup en Mac (VS Code o Zed, ver `../VSCODE_MAC.md`)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py makemigrations ventas
python manage.py migrate
python manage.py createsuperuser   # vendedor/admin, para probar
python manage.py test ventas
python manage.py runserver
```

Token para probar la API:
```bash
python manage.py drf_create_token <usuario>
# o desde el shell: Token.objects.create(user=...)
```

## Probar el sync (offline -> online, simulado)
```bash
curl http://127.0.0.1:8000/api/health/
curl -X POST http://127.0.0.1:8000/api/sync/ \
  -H "Authorization: Token <TOKEN>" -H "Content-Type: application/json" \
  -d '{"device_id":"iphone-jose","sales":[{"client_uuid":"11111111-1111-4111-8111-111111111111","cliente":"Público General","manga":"Corta","estilo":"Lisa","talla":"38","cantidad":2,"precio_unitario":"150.00","total":"300.00","metodo_pago":"Efectivo","estado":"activa","corte_hecho":false,"fecha":"2026-11-27T14:03:00-06:00","client_updated_at":"2026-11-27T14:03:00-06:00"}]}'
# Mandarlo otra vez: no duplica (idempotente por client_uuid).
curl "http://127.0.0.1:8000/api/analytics/kpis/?vista=jornada" -H "Authorization: Token <TOKEN>"
```

## Endpoints
- `GET /api/health/` (sin auth)
- `POST /api/sync/` — upsert en lote por `client_uuid`
- `GET /api/sales/?estado=activa&metodo_pago=Efectivo&corte_hecho=false&q=...`
- `PATCH /api/sales/<uuid>/anular/` con `{"motivo_anulacion": "Devolución"}`
- `PATCH /api/sales/<uuid>/restaurar/`
- `GET /api/analytics/kpis/?vista=jornada|mes` — KPIs con %: jornada contra jornada pasada; mes contra mes pasado por promedio de jornada
- `GET /api/sync/pull/` — bajar todo el historial (incluidas anuladas) para un teléfono nuevo
- `GET /api/analytics/summary/?rango=hoy|semana|mes` (compatibilidad)
- `GET/POST /api/client-prices/`

## Base de datos
Local: SQLite (`db.sqlite3`, no se sube a Git).
Prod: definir `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT` y `DJANGO_SECRET_KEY`, `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`.
