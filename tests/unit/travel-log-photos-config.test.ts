import { describe, expect, it, vi } from "vitest";
import { testConfig } from "../helpers/config";
import { openPhoto } from "@/server/storage";

// F050, criterio 10b: configuración de la cuota de la bitácora. Además, D-279: la lectura de la foto va en flujo.
describe("criterio 10b: BLOB_TRAVEL_LOG_QUOTA_BYTES", () => {
  it("sin la variable el límite es 300 000 000", () => {
    expect(testConfig().travelLogQuotaBytes).toBe(300_000_000);
  });

  it("un valor válido se aplica", () => {
    expect(testConfig({ BLOB_TRAVEL_LOG_QUOTA_BYTES: "20" }).travelLogQuotaBytes).toBe(20);
  });

  it.each(["abc", "0", "-5", "1.5"])("con %j la carga de la configuración falla", (value) => {
    expect(() => testConfig({ BLOB_TRAVEL_LOG_QUOTA_BYTES: value })).toThrow();
  });
});

describe("D-279: lectura en flujo desde Blob", () => {
  it("reenvía el cuerpo sin armarlo en memoria", async () => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array([1, 2, 3])); controller.close(); } });
    const fetchMock = vi.fn(async () => new Response(stream, { headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const file = await openPhoto("https://blob.invalid/firmada", { STORAGE_DRIVER: "blob" });
      expect(file.body).toBeInstanceOf(ReadableStream);
      expect(file.body).toBe(fetchMock.mock.results[0] && (await fetchMock.mock.results[0].value).body);
      expect(file.contentType).toBe("image/png");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falla si Blob no responde bien", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    try {
      await expect(openPhoto("https://blob.invalid/x", { STORAGE_DRIVER: "blob" })).rejects.toThrow("photo_download_failed");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
