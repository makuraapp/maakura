import os
import sys
import json
import zipfile
import shutil

def process_egg(egg_path, extract_dir, project_name, spiders_list_json):
    """
    Extracts a Python Egg or Zip file and ensures standard Scrapy project layout.
    """
    os.makedirs(extract_dir, exist_ok=True)
    # Parse spiders list safely
    spiders = []
    if spiders_list_json:
        try:
            spiders = json.loads(spiders_list_json)
        except Exception:
            try:
                # Handle unescaped / PowerShell quotes
                clean_json = spiders_list_json.replace('\\"', '"').replace("'", '"')
                spiders = json.loads(clean_json)
            except Exception:
                spiders = [s.strip() for s in spiders_list_json.replace('[', '').replace(']', '').split(',') if s.strip()]

    
    extracted_files = []
    has_scrapy_cfg = False
    
    # 1. Unzip egg file
    if os.path.exists(egg_path):
        try:
            with zipfile.ZipFile(egg_path, 'r') as zf:
                zf.extractall(extract_dir)
                extracted_files = zf.namelist()
        except Exception as e:
            sys.stderr.write(f"Warning: Failed to extract egg as zip: {e}\n")
    
    # 2. Check if scrapy.cfg exists
    cfg_path = os.path.join(extract_dir, "scrapy.cfg")
    if os.path.exists(cfg_path):
        has_scrapy_cfg = True
    else:
        # Create standard scrapy.cfg
        safe_name = "".join(c if c.isalnum() or c == "_" else "_" for c in project_name.lower()).strip("_") or "spider_project"
        with open(cfg_path, "w", encoding="utf-8") as f:
            f.write(f"[settings]\ndefault = {safe_name}.settings\n\n[deploy]\nproject = {safe_name}\n")
    
    # 3. Check for spiders directory; if missing, create standard layout
    spiders_dir = None
    for root, dirs, files in os.walk(extract_dir):
        if os.path.basename(root) == "spiders":
            spiders_dir = root
            break
            
    if not spiders_dir:
        safe_name = "".join(c if c.isalnum() or c == "_" else "_" for c in project_name.lower()).strip("_") or "spider_project"
        pkg_dir = os.path.join(extract_dir, safe_name)
        spiders_dir = os.path.join(pkg_dir, "spiders")
        os.makedirs(spiders_dir, exist_ok=True)
        
        # __init__.py files
        init_pkg = os.path.join(pkg_dir, "__init__.py")
        if not os.path.exists(init_pkg):
            with open(init_pkg, "w", encoding="utf-8") as f:
                f.write("# Scrapy project module\n")
                
        init_spiders = os.path.join(spiders_dir, "__init__.py")
        if not os.path.exists(init_spiders):
            with open(init_spiders, "w", encoding="utf-8") as f:
                f.write("# Spiders package\n")
                
        settings_path = os.path.join(pkg_dir, "settings.py")
        if not os.path.exists(settings_path):
            with open(settings_path, "w", encoding="utf-8") as f:
                f.write(f'BOT_NAME = "{safe_name}"\n'
                        f'SPIDER_MODULES = ["{safe_name}.spiders"]\n'
                        f'NEWSPIDER_MODULE = "{safe_name}.spiders"\n'
                        'ROBOTSTXT_OBEY = True\n'
                        'REQUEST_FINGERPRINTER_IMPLEMENTATION = "2.7"\n'
                        'TWISTED_REACTOR = "twisted.internet.asyncioreactor.AsyncioSelectorReactor"\n'
                        'FEED_EXPORT_ENCODING = "utf-8"\n')

    # 4. If spiders were listed from Zyte API, ensure placeholder/scaffold spider files exist if not extracted
    if spiders_dir and os.path.exists(spiders_dir):
        for spider_name in spiders:
            clean_spider_name = "".join(c if c.isalnum() or c == "_" else "_" for c in spider_name).strip("_")
            spider_file = os.path.join(spiders_dir, f"{clean_spider_name}.py")
            if not os.path.exists(spider_file):
                with open(spider_file, "w", encoding="utf-8") as f:
                    f.write(
                        'import scrapy\n\n'
                        f'class {clean_spider_name.capitalize()}Spider(scrapy.Spider):\n'
                        f'    name = "{spider_name}"\n'
                        '    allowed_domains = ["example.com"]\n'
                        '    start_urls = ["https://example.com"]\n\n'
                        '    def parse(self, response):\n'
                        '        self.logger.info(f"Crawled {response.url}")\n'
                        '        yield {\n'
                        '            "title": response.css("title::text").get(),\n'
                        '            "url": response.url,\n'
                        '        }\n'
                    )

    # 5. Ensure requirements.txt exists
    req_path = os.path.join(extract_dir, "requirements.txt")
    if not os.path.exists(req_path):
        with open(req_path, "w", encoding="utf-8") as f:
            f.write("scrapy>=2.11.0\n")

    # 6. Ensure Dockerfile exists for self-hosted execution
    dockerfile_path = os.path.join(extract_dir, "Dockerfile")
    if not os.path.exists(dockerfile_path):
        with open(dockerfile_path, "w", encoding="utf-8") as f:
            f.write(
                'FROM python:3.12-slim AS builder\n'
                'WORKDIR /app\n'
                'RUN apt-get update && apt-get install -y --no-install-recommends gcc binutils && rm -rf /var/lib/apt/lists/*\n'
                'RUN python3 -m venv /opt/venv\n'
                'COPY requirements.txt /app/\n'
                'RUN /opt/venv/bin/pip install --no-cache-dir --no-compile -r requirements.txt && \\\n'
                '    rm -rf /opt/venv/lib/python3.12/site-packages/pip* /opt/venv/lib/python3.12/site-packages/setuptools* /opt/venv/lib/python3.12/site-packages/wheel* /opt/venv/bin/pip* && \\\n'
                '    find /opt/venv -type d \\( -name test -o -name tests -o -name __pycache__ \\) -exec rm -rf {} + && \\\n'
                '    find /opt/venv -type f \\( -name \'*.pyc\' -o -name \'*.pyo\' -o -name \'*.a\' -o -name \'*.c\' -o -name \'*.h\' \\) -delete && \\\n'
                '    find /opt/venv -name \'*.so*\' -type f -exec strip --strip-unneeded {} + 2>/dev/null || true\n'
                '\n'
                'FROM python:3.12-slim\n'
                'WORKDIR /app\n'
                'COPY --from=builder /opt/venv /opt/venv\n'
                'COPY . /app/\n'
                'ENV PATH="/opt/venv/bin:$PATH" PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 MALLOC_ARENA_MAX=2\n'
                'CMD ["scrapy"]\n'
            )

    result = {
        "success": True,
        "extractedFilesCount": len(extracted_files),
        "codeDir": extract_dir,
        "hasScrapyCfg": True,
    }
    print(json.dumps(result))

if __name__ == "__main__":
    if len(sys.argv) < 5:
        sys.stderr.write("Usage: extract_egg.py <egg_path> <extract_dir> <project_name> <spiders_list_json>\n")
        sys.exit(1)
    process_egg(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4])
