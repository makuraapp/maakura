from __future__ import annotations
import unittest
from dataclasses import dataclass
from src.scrapy_integration.collector import ScrapyCollector, normalize_item_payload

# 1. Dataclass item
@dataclass
class CustomDataclassItem:
    title: str
    price: float
    tags: list[str]


# 2. Generic object with __dict__
class CustomPlainItem:
    def __init__(self, name: str, value: int):
        self.name = name
        self.value = value


class TestAllItemTypes(unittest.TestCase):
    def test_dict_item_normalization(self):
        raw = {"name": "Example", "count": 10}
        norm = normalize_item_payload(raw)
        self.assertEqual(norm, {"name": "Example", "count": 10})

    def test_dataclass_item_normalization(self):
        item = CustomDataclassItem(title="Dataclass Title", price=29.99, tags=["a", "b"])
        norm = normalize_item_payload(item)
        self.assertEqual(norm, {"title": "Dataclass Title", "price": 29.99, "tags": ["a", "b"]})

    def test_plain_object_item_normalization(self):
        item = CustomPlainItem(name="Plain", value=123)
        norm = normalize_item_payload(item)
        self.assertEqual(norm, {"name": "Plain", "value": 123})

    def test_attr_item_normalization(self):
        try:
            import attr
            @attr.s
            class CustomAttrItem:
                name = attr.ib()
                score = attr.ib(default=95)
            item = CustomAttrItem(name="Attr Name", score=100)
            norm = normalize_item_payload(item)
            self.assertEqual(norm, {"name": "Attr Name", "score": 100})
        except ImportError:
            self.skipTest("attrs library not installed in this environment")

    def test_pydantic_item_normalization(self):
        try:
            import pydantic
            class CustomPydanticItem(pydantic.BaseModel):
                author: str
                quotes_count: int
            item = CustomPydanticItem(author="Jane Doe", quotes_count=42)
            norm = normalize_item_payload(item)
            self.assertEqual(norm, {"author": "Jane Doe", "quotes_count": 42})
        except ImportError:
            self.skipTest("pydantic library not installed in this environment")

    def test_scrapy_item_normalization(self):
        try:
            import scrapy
            class CustomScrapyItem(scrapy.Item):
                quote = scrapy.Field()
                author = scrapy.Field()
            item = CustomScrapyItem(quote="Hello world", author="John Doe")
            norm = normalize_item_payload(item)
            self.assertEqual(norm, {"quote": "Hello world", "author": "John Doe"})
        except ImportError:
            self.skipTest("scrapy library not installed in this environment")

    def test_log_extraction_class_call_format(self):
        logs = [
            "2026-09-12 10:00:00 [scrapy.core.scraper] DEBUG: Scraped from <https://quotes.toscrape.com/page/1/>",
            "QuoteItem(author='Albert Einstein', quote='Life is like riding a bicycle', tags=['science'])",
            "2026-09-12 10:00:01 [scrapy.core.scraper] DEBUG: Scraped from <https://quotes.toscrape.com/page/2/>",
            "{'author': 'Marie Curie', 'quote': 'Nothing in life is to be feared'}",
        ]
        extracted = ScrapyCollector.extract_items_from_logs(logs)
        self.assertEqual(len(extracted), 2)
        by_author = {it["author"]: it for it in extracted}
        self.assertIn("Albert Einstein", by_author)
        self.assertEqual(by_author["Albert Einstein"]["quote"], "Life is like riding a bicycle")
        self.assertEqual(by_author["Albert Einstein"]["tags"], ["science"])
        self.assertIn("Marie Curie", by_author)
        self.assertEqual(by_author["Marie Curie"]["quote"], "Nothing in life is to be feared")
