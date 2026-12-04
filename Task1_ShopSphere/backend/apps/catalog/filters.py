"""Filtering and search support for product catalog."""

import django_filters
from django.contrib.postgres.search import SearchQuery, SearchVector
from django.db import connection
from django.db.models import Q

from .models import Product


class ProductFilter(django_filters.FilterSet):
    """Filter products by category tree, price range, stock, brand, and search query."""

    category = django_filters.CharFilter(method="filter_category")
    min_price = django_filters.NumberFilter(field_name="base_price", lookup_expr="gte")
    max_price = django_filters.NumberFilter(field_name="base_price", lookup_expr="lte")
    in_stock = django_filters.BooleanFilter(method="filter_in_stock")
    brand = django_filters.CharFilter(field_name="brand", lookup_expr="iexact")
    is_featured = django_filters.BooleanFilter(field_name="is_featured")
    search = django_filters.CharFilter(method="filter_search")

    class Meta:
        model = Product
        fields = [
            "category",
            "min_price",
            "max_price",
            "in_stock",
            "brand",
            "is_featured",
            "search",
        ]

    def filter_category(self, queryset, name, value: str):
        slug = value.strip()
        return queryset.filter(Q(category__slug=slug) | Q(category__parent__slug=slug))

    def filter_in_stock(self, queryset, name, value: bool):
        if value:
            return queryset.filter(variants__is_active=True, variants__stock_qty__gt=0).distinct()
        return queryset

    def filter_search(self, queryset, name, value: str):
        term = value.strip()
        if not term:
            return queryset

        text_match = (
            Q(name__icontains=term)
            | Q(subtitle__icontains=term)
            | Q(brand__icontains=term)
            | Q(description__icontains=term)
        )
        if connection.vendor == "postgresql":
            vector = (
                SearchVector("name", weight="A")
                + SearchVector("brand", weight="B")
                + SearchVector("description", weight="C")
            )
            return queryset.annotate(search_doc=vector).filter(
                Q(search_doc=SearchQuery(term)) | text_match
            )
        return queryset.filter(text_match)
