import scrapy


class ErrorSpider(scrapy.Spider):
    name = "error_spider"
    start_urls = ["https://quotes.toscrape.com/"]

    def parse(self, response):
        raise RuntimeError("Deliberate crawler runtime error for failure testing")
