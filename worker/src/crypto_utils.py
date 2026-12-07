from __future__ import annotations

import hashlib
import json
import os
from typing import Any, Dict, Optional


def _get_encryption_keys() -> list[bytes]:
    env_secret = (
        os.environ.get("ENCRYPTION_KEY")
        or os.environ.get("NEXTAUTH_SECRET")
        or os.environ.get("SECRET_KEY")
    )
    secrets = []
    if env_secret:
        secrets.append(env_secret)
    secrets.append("maakura-default-secure-secret-key-32b")
    secrets.append("scrapy-platform-default-secure-secret-key-32b")
    return [hashlib.sha256(s.encode("utf-8")).digest() for s in secrets]


def decrypt_credentials(encrypted_str: Optional[str]) -> Optional[Dict[str, Any]]:
    """Decrypt AES-256-GCM formatted ciphertext (v1:iv:tag:ciphertext)."""
    if not encrypted_str or not isinstance(encrypted_str, str) or not encrypted_str.startswith("v1:"):
        return None

    try:
        parts = encrypted_str.split(":")
        if len(parts) != 4:
            return None

        _, iv_hex, tag_hex, cipher_hex = parts
        iv = bytes.fromhex(iv_hex)
        tag = bytes.fromhex(tag_hex)
        ciphertext = bytes.fromhex(cipher_hex)

        try:
            from cryptography.hazmat.primitives.ciphers.aead import AESGCM
        except ImportError:
            return None

        plaintext = None
        for key in _get_encryption_keys():
            try:
                aesgcm = AESGCM(key)
                decrypted_bytes = aesgcm.decrypt(iv, ciphertext + tag, None)
                plaintext = decrypted_bytes.decode("utf-8")
                break
            except Exception:
                continue

        if plaintext is None:
            return None

        try:
            return json.loads(plaintext)
        except Exception:
            return {"raw": plaintext}
    except Exception:
        return None
