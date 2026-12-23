"""Crea el usuario y el token de sincronizacion desde variables de entorno.

En Render gratis no hay Shell, asi que esto corre en el build:
  DJANGO_SUPERUSER_USERNAME, DJANGO_SUPERUSER_PASSWORD, SYNC_API_TOKEN
El token lo elige Jose en Render y lo pega igual en el telefono.
Nunca va en el repo.
"""
import os

from django.contrib.auth.models import User
from django.core.management.base import BaseCommand
from rest_framework.authtoken.models import Token


class Command(BaseCommand):
    help = "Crea/actualiza el usuario de sync y su token desde variables de entorno"

    def handle(self, *args, **options):
        username = os.environ.get("DJANGO_SUPERUSER_USERNAME", "").strip()
        password = os.environ.get("DJANGO_SUPERUSER_PASSWORD", "")
        token_key = os.environ.get("SYNC_API_TOKEN", "").strip()
        if not username or not password or not token_key:
            self.stdout.write("Sin variables de usuario/token: se omite crear usuario sync.")
            return
        if len(token_key) < 20:
            self.stdout.write("SYNC_API_TOKEN debe tener al menos 20 caracteres: se omite.")
            return
        user, _ = User.objects.get_or_create(username=username)
        user.is_staff = True
        user.is_superuser = True
        user.set_password(password)
        user.save()
        Token.objects.update_or_create(user=user, defaults={"key": token_key})
        self.stdout.write(f"Usuario sync listo: {username}")
