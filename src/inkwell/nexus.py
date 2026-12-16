from __future__ import annotations

import base64
import json
import mimetypes
import os
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from openai import OpenAI


class NexusConfigError(RuntimeError):
    pass


@dataclass
class NexusReceipt:
    requested_model: str
    served_model: str | None
    latency_ms: float
    prompt_tokens: int | None
    completion_tokens: int | None
    total_tokens: int | None
    estimated_cost_usd: float | None
    image_attached: bool

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class NexusClient:
    """Small OpenAI-compatible Nexus wrapper.

    The default `auto` model is intentional: on Nexus Pro/Team accounts, direct
    open-model IDs may be refused while `auto` routes to an appropriate model.
    """

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str = "https://api.fireworks.ai/inference/v1",
        model: str = "auto",
        input_cost_per_million: float | None = None,
        output_cost_per_million: float | None = None,
    ) -> None:
        key = api_key or os.environ.get("FIREWORKS_API_KEY")
        if not key:
            raise NexusConfigError(
                "FIREWORKS_API_KEY is not set. Run `nexus login` and export the key first."
            )
        self.client = OpenAI(api_key=key, base_url=base_url)
        self.model = model
        self.input_cost_per_million = input_cost_per_million
        self.output_cost_per_million = output_cost_per_million

    def _image_part(self, image_path: str | Path) -> dict[str, Any]:
        path = Path(image_path)
        raw = path.read_bytes()
        if len(raw) >= 9_500_000:
            raise ValueError("image is too close to the 10MB request limit; crop or resize it")
        mime = mimetypes.guess_type(path.name)[0] or "image/png"
        encoded = base64.b64encode(raw).decode("ascii")
        return {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{encoded}"}}

    def complete_json(
        self,
        prompt: str,
        image_path: str | Path | None = None,
        max_tokens: int = 1200,
    ) -> tuple[dict[str, Any], NexusReceipt, str]:
        content: list[dict[str, Any]] = [
            {
                "type": "text",
                "text": prompt + "\n\nReturn only valid JSON. Do not use Markdown fences.",
            }
        ]
        if image_path is not None:
            content.append(self._image_part(image_path))

        started = time.perf_counter()
        response = self.client.chat.completions.create(
            model=self.model,
            messages=[{"role": "user", "content": content}],
            temperature=0,
            max_tokens=max_tokens,
        )
        latency_ms = (time.perf_counter() - started) * 1000

        text = response.choices[0].message.content or ""
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"model did not return valid JSON: {text[:500]}") from exc

        usage = getattr(response, "usage", None)
        prompt_tokens = getattr(usage, "prompt_tokens", None)
        completion_tokens = getattr(usage, "completion_tokens", None)
        total_tokens = getattr(usage, "total_tokens", None)
        estimated_cost = None
        if self.input_cost_per_million is not None and prompt_tokens is not None:
            estimated_cost = prompt_tokens / 1_000_000 * self.input_cost_per_million
        if self.output_cost_per_million is not None and completion_tokens is not None:
            output_cost = completion_tokens / 1_000_000 * self.output_cost_per_million
            estimated_cost = (estimated_cost or 0) + output_cost

        receipt = NexusReceipt(
            requested_model=self.model,
            served_model=getattr(response, "model", None),
            latency_ms=latency_ms,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=total_tokens,
            estimated_cost_usd=estimated_cost,
            image_attached=image_path is not None,
        )
        return parsed, receipt, text
