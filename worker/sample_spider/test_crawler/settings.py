BOT_NAME = "test_crawler"

SPIDER_MODULES = ["test_crawler.spiders"]
NEWSPIDER_MODULE = "test_crawler.spiders"

ROBOTSTXT_OBEY = False
REQUEST_FINGERPRINTER_IMPLEMENTATION = "2.7"
TWISTED_REACTOR = "twisted.internet.asyncioreactor.AsyncioSelectorReactor"
FEED_EXPORT_ENCODING = "utf-8"
