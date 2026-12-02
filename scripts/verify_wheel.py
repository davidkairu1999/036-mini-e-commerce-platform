"""Verify the installed wheel over real HTTP, including a persisted restart."""

import json
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import venv
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    qa = root / ".qa"
    qa.mkdir(exist_ok=True)
    wheels = list((root / "backend" / "dist").glob("*.whl"))
    assert len(wheels) == 1, "Expected one wheel"
    with tempfile.TemporaryDirectory(prefix="wheel-", dir=qa) as folder:
        temporary = Path(folder)
        environment = temporary / "environment"
        venv.EnvBuilder(with_pip=True).create(environment)
        python = environment / "bin" / "python"
        subprocess.run(
            [
                str(python),
                "-m",
                "pip",
                "--disable-pip-version-check",
                "install",
                "--constraint",
                str(root / "backend/requirements-dev.txt"),
                str(wheels[0]),
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run(
            [
                str(python),
                "-I",
                "-c",
                "import commerce,pathlib,sys; "
                "p=pathlib.Path(commerce.__file__).resolve(); "
                "assert 'site-packages' in p.parts; "
                "assert p.is_relative_to(pathlib.Path(sys.prefix)); "
                "print('PASS: installed import outside source tree')",
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run([str(python), "-m", "pip", "check"], check=True, cwd=temporary)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        base = f"http://127.0.0.1:{port}"

        def request(path, payload=None, method=None, extra_headers=None):
            headers = {
                "Origin": base,
                "X-Requested-With": "Project100",
                **(extra_headers or {}),
            }
            if payload is not None:
                headers["Content-Type"] = "application/json"
            req = urllib.request.Request(
                base + path,
                data=json.dumps(payload).encode() if payload is not None else None,
                headers=headers,
                method=method,
            )
            with urllib.request.urlopen(req, timeout=5) as response:
                return None if response.status == 204 else json.load(response)

        def start():
            process = subprocess.Popen(
                [
                    str(python),
                    "-I",
                    "-m",
                    "commerce",
                    "--db",
                    str(temporary / "probe.sqlite"),
                    "--port",
                    str(port),
                    "--seed",
                ],
                cwd=temporary,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Installed server failed to start")
                try:
                    request("/api/health")
                    return process
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.05)
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError("Installed server not ready")

        process = start()
        try:
            assert request("/api/products")["total"] == 8
            cart = request("/api/carts", {})
            cart_path = "/api/carts/" + cart["id"]
            for product, quantity in [("p1", 2), ("p3", 1)]:
                cart = request(
                    cart_path + "/items/" + product,
                    {"quantity": quantity, "expected_revision": cart["revision"]},
                    method="PUT",
                )
            assert cart["total_cents"] == 6400 and cart["revision"] == 2
            key = {"Idempotency-Key": "installed-wheel-checkout-0001"}
            attempt = {"expected_revision": 2}
            order = request(cart_path + "/checkout", attempt, extra_headers=key)
            assert order["total_cents"] == 6400
            assert [
                (line["product_id"], line["quantity"]) for line in order["lines"]
            ] == [("p1", 2), ("p3", 1)]
            assert request(cart_path)["items"] == []
            assert request(cart_path)["revision"] == 3
            assert request(cart_path + "/checkout", attempt, extra_headers=key) == order
            edited = request(
                cart_path + "/items/p6",
                {"quantity": 1, "expected_revision": 3},
                method="PUT",
            )
            assert edited["revision"] == 4
            assert request(cart_path + "/checkout", attempt, extra_headers=key) == order
            assert request(cart_path) == edited
            try:
                request(
                    cart_path + "/checkout", {"expected_revision": 4}, extra_headers=key
                )
            except urllib.error.HTTPError as error:
                assert error.code == 409
            else:
                raise AssertionError("Conflicting idempotency key reuse was accepted")
            assert request(cart_path + "/orders") == [order]
        finally:
            process.terminate()
            process.wait(timeout=10)
        process = start()
        try:
            assert request(cart_path) == edited
            assert request(cart_path + "/orders") == [order]
            assert request(cart_path + "/orders/" + order["id"]) == order
            assert request(cart_path + "/checkout", attempt, extra_headers=key) == order
            assert request("/api/products/p1")["stock"] == 10
            assert request("/api/products/p3")["stock"] == 7
            assert request("/api/products/p6")["stock"] == 10
            assert request(cart_path) == edited
        finally:
            process.terminate()
            process.wait(timeout=10)
    print(
        "PASS: installed wheel, real HTTP revisioned cart, authoritative checkout, "
        "idempotent order replay after cart edits, "
        "stock decrements and restart persistence"
    )


if __name__ == "__main__":
    main()
