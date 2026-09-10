import scrapy


class QuotesSpider(scrapy.Spider):
    name = "quotes"
    start_urls = ["https://quotes.toscrape.com/"]

    def __init__(self, max_items="5", *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.max_items = int(max_items)
        self.count = 0

    def parse(self, response):
        for quote in response.css("div.quote"):
            if self.count >= self.max_items:
                break
            text = quote.css("span.text::text").get()
            author = quote.css("small.author::text").get()
            tags = quote.css("div.tags a.tag::text").getall()
            self.count += 1
            yield {
                "text": text,
                "author": author,
                "tags": tags,
            }
