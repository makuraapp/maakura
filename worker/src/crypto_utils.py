from __future__ import annotations

import hashlib
import json
import os
from typing import Any, Dict, Optional


def _get_encryption_key() -> bytes:
    secret = (
        os.environ.get("ENCRYPTION_KEY")
        or os.environ.get("NEXTAUTH_SECRET")
        or os.environ.get("SECRET_KEY")
        or "scrapy-platform-default-secure-secret-key-32b"
    )
    return hashlib.sha256(secret.encode("utf-8")).digest()


def decrypt_credentials(encrypted_str: Optional[str]) -> Optional[Dict[str, Any]]:
    """Decrypt AES-256-GCM formatted ciphertext (v1:iv:tag:ciphertext)."""
    if not encrypted_str or not isinstance(encrypted_str, str) or not encrypted_str.startswith("v1:"):
        return None

    try:
        parts = encrypted_str.split(":")
        if len(parts) != 4:
            return None

        _, iv_hex, tag_hex, cipher_hex = parts
        key = _get_encryption_key()

        iv = bytes.fromhex(iv_hex)
        tag = bytes.fromhex(tag_hex)
        ciphertext = bytes.fromhex(cipher_hex)

        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
            aesgcm = AESGCM(key)
            decrypted_bytes = aesgcm.decrypt(iv, ciphertext + tag, None)
            plaintext = decrypted_bytes.decode("utf-8")
        except ImportError:
            # Fallback if cryptography library is not yet installed in runtime
            return None

        try:
            return json.loads(plaintext)
        except Exception:
            return {"raw": plaintext}
    except Exception:
        return None
