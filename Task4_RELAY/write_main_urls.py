import os

filepath = r'C:\Users\guntu\.cline\data\workspaces\chat\relay-monorepo\packages\backend\myproject\urls.py'

content = (
    "from django.contrib import admin\n"
    "from django.urls import path, include\n"
    "from myproject.users.views import HealthCheckView\n\n"
    "urlpatterns = [\n"
    "    path(\"admin/\", admin.site.urls),\n"
    "    path(\"api/\", include("myproject.users.urls")),\n"
    "]"
)

os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)

print('main urls.py written successfully')
