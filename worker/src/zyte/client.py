from __future__ import annotations

from typing import Any, Dict, List, Optional
import requests
from requests.auth import HTTPBasicAuth
import structlog

logger = structlog.get_logger(__name__)


class ZyteClient:
    """Client for Zyte Scrapy Cloud REST API, Storage API, and Dashboard API v2."""

    MANAGEMENT_BASE_URL = "https://app.zyte.com/api"
    STORAGE_BASE_URL = "https://storage.zyte.com"
    DESCOPE_BASE_URL = "https://api.euc1.descope.com/v1"
    DESCOPE_PROJECT_ID = "Peuc12uXaw1Kx4I4bASuEH6qejB46s0j"

    def __init__(
        self,
        api_key: Optional[str] = None,
        session_jwt: Optional[str] = None,
        refresh_jwt: Optional[str] = None,
        timeout: float = 30.0,
    ):
        if not api_key and not session_jwt and not refresh_jwt:
            raise ValueError("Zyte API Key or Session JWT is required")
        self.api_key = api_key.strip() if api_key else None
        self.session_jwt = session_jwt.strip() if session_jwt else None
        self.refresh_jwt = refresh_jwt.strip() if refresh_jwt else None
        self.timeout = timeout

        if self.api_key:
            self._auth = HTTPBasicAuth(self.api_key, "")
        else:
            self._auth = None

    @classmethod
    def login(cls, email: str, password: str, timeout: float = 30.0) -> Dict[str, Any]:
        """Perform Descope password signin with email and password."""
        url = f"{cls.DESCOPE_BASE_URL}/auth/password/signin"
        headers = {
            "Authorization": f"Bearer {cls.DESCOPE_PROJECT_ID}",
            "Content-Type": "application/json",
            "x-descope-project-id": cls.DESCOPE_PROJECT_ID,
        }
        payload = {"loginId": email.strip(), "password": password.strip()}
        resp = requests.post(url, json=payload, headers=headers, timeout=timeout)
        data = resp.json()
        if resp.status_code != 200 or data.get("errorCode"):
            raise RuntimeError(data.get("errorMessage") or data.get("errorDescription") or "Descope login failed")
        return data

    def _get_headers(self) -> Dict[str, str]:
        headers = {"Accept": "application/json"}
        if self.session_jwt:
            headers["Authorization"] = f"Bearer {self.session_jwt}"
        return headers

    def list_projects_v2(self, organization_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """List projects from Zyte Dashboard v2 API."""
        if not self.session_jwt:
            return []
        query = f"?organization={organization_id}&show=all&user=all&extra_field=flags" if organization_id else "?show=all&user=all&extra_field=flags"
        url = f"https://app.zyte.com/api/v2/projects{query}"
        headers = self._get_headers()
        headers["x-feature"] = "master"

        resp = requests.get(url, headers=headers, timeout=self.timeout)
        if resp.status_code == 200:
            data = resp.json()
            return data.get("results", [])
        return []

    def list_spiders(self, project_id: str) -> List[Dict[str, Any]]:
        """List spiders in a Zyte project."""
        url = f"{self.MANAGEMENT_BASE_URL}/spiders/list.json"
        params = {"project": project_id}
        resp = requests.get(url, params=params, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        data = resp.json()

        if data.get("status") == "error":
            raise RuntimeError(data.get("message", "Error listing Zyte spiders"))

        raw_spiders = data.get("spiders", [])
        result = []
        for s in raw_spiders:
            if isinstance(s, str):
                result.append({"id": s, "name": s, "type": "manual"})
            elif isinstance(s, dict):
                result.append({
                    "id": s.get("id") or s.get("name", ""),
                    "name": s.get("name") or s.get("id", ""),
                    "type": s.get("type", "manual"),
                })
        return result

    def schedule_run(
        self,
        project_id: str,
        spider_name: str,
        spider_args: Optional[Dict[str, Any]] = None,
        units: Optional[int] = None,
        priority: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Schedule a spider job on Zyte Scrapy Cloud."""
        url = f"{self.MANAGEMENT_BASE_URL}/run.json"
        data: Dict[str, Any] = {
            "project": project_id,
            "spider": spider_name,
        }
        if units is not None:
            data["units"] = units
        if priority is not None:
            data["priority"] = priority
        if spider_args:
            for k, v in spider_args.items():
                data[k] = v

        resp = requests.post(url, data=data, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        res_data = resp.json()

        if res_data.get("status") == "error":
            raise RuntimeError(res_data.get("message", "Error scheduling Zyte job"))

        return res_data

    def list_jobs(
        self,
        project_id: str,
        spider: Optional[str] = None,
        state: Optional[str] = None,
        count: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        """List jobs in a Zyte project."""
        url = f"{self.MANAGEMENT_BASE_URL}/jobs/list.json"
        params: Dict[str, Any] = {"project": project_id}
        if spider:
            params["spider"] = spider
        if state:
            params["state"] = state
        if count:
            params["count"] = count

        resp = requests.get(url, params=params, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        data = resp.json()
        return data.get("jobs", [])

    def stop_job(self, project_id: str, job_id: str) -> bool:
        """Stop / cancel a running Zyte job."""
        url = f"{self.MANAGEMENT_BASE_URL}/jobs/stop.json"
        data = {"project": project_id, "job": job_id}
        resp = requests.post(url, data=data, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        res = resp.json()
        return res.get("status") in {"ok", "stopped"}

    def get_items(self, job_key: str, offset: int = 0, limit: int = 100) -> List[Dict[str, Any]]:
        """Fetch scraped items from storage.zyte.com."""
        url = f"{self.STORAGE_BASE_URL}/items/{job_key}"
        params = {"format": "json", "offset": offset, "count": limit}
        resp = requests.get(url, params=params, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, list) else []

    def get_stats(self, job_key: str) -> Dict[str, Any]:
        """Fetch Scrapy stats from storage.zyte.com."""
        url = f"{self.STORAGE_BASE_URL}/stats/{job_key}"
        try:
            resp = requests.get(url, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
            if resp.status_code == 200:
                data = resp.json()
                return data if isinstance(data, dict) else {}
        except Exception:
            pass
        return {}

    def get_logs(self, job_key: str, offset: int = 0, limit: int = 500) -> List[Dict[str, Any]]:
        """Fetch logs from storage.zyte.com."""
        url = f"{self.STORAGE_BASE_URL}/logs/{job_key}"
        params = {"format": "json", "offset": offset, "count": limit}
        resp = requests.get(url, params=params, auth=self._auth, headers=self._get_headers(), timeout=self.timeout)
        resp.raise_for_status()
        data = resp.json()
        return data if isinstance(data, list) else data.get("logs", [])
