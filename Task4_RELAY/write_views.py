import os

filepath = r'C:\Users\guntu\.cline\data\workspaces\chat\relay-monorepo\packages\backend\myproject\users\views.py'

content = r'''from django.http import JsonResponse
from django.views import View
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from .serializers import RegisterSerializer
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView


class HealthCheckView(APIView):
    def get(self, request, *args, **kwargs):
        return Response({"status": "ok", "message": "RELAY backend is running"})


class RegisterView(APIView):
    def post(self, request, *args, **kwargs):
        serializer = RegisterSerializer(data=request.data)
        if serializer.is_valid():
            data = serializer.save(request=request)
            return Response(data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
'''

# Ensure directory exists
os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)

print('views.py written successfully')
