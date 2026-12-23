from django.urls import include, path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register(r"sales", views.SaleViewSet, basename="sale")
router.register(r"client-prices", views.ClientPriceViewSet, basename="client-price")

urlpatterns = [
    path("health/", views.health, name="health"),
    path("sync/", views.sync_sales, name="sync"),
    path("analytics/summary/", views.analytics_summary, name="analytics-summary"),
    path("analytics/kpis/", views.analytics_kpis, name="analytics-kpis"),
    path("sync/pull/", views.sync_pull, name="sync-pull"),
    path("", include(router.urls)),
]
