import os

filepath = r'C:\Users\guntu\.cline\data\workspaces\chat\relay-monorepo\packages\backend\myproject\users\urls.py'

content = (
    "from django.urls import path\n"
    "from .views import HealthCheckView, RegisterView\n"
    "from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView\n\n"
    "urlpatterns = [\n"
    "    path(\"health/\", HealthCheckView.as_view(), name=\"health\"),\n"
    "    path(\"register/\", RegisterView.as_view(), name=\"register\"),\n"
    "    path(\"token/\", TokenObtainPairView.as_view(), name=\"token_obtain_pair\"),\n"
    "    path(\"token/refresh/\", TokenRefreshView.as_view(), name=\"token_refresh\"),\n"
    "]"
)

os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)

print('urls.py written successfully')
