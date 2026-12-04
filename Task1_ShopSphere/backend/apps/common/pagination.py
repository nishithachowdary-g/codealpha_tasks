"""Shared pagination classes."""

from rest_framework.pagination import PageNumberPagination


class StandardResultsPagination(PageNumberPagination):
    """Default page-number pagination with bounded page size."""

    page_size = 12
    page_size_query_param = "page_size"
    max_page_size = 48
