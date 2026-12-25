
import {
    describe,
    expect,
    it,
  } from "vitest";

  import {
    isAllowedOrigin,
    readLimitedBody,
    readLimitedJson,
    MAX_MCP_BODY_BYTES,
    MAX_API_BODY_BYTES,
  } from "../src/security/request";

  const URL = "http://localhost:3000/mcp";

  function makeRequest(
    body: string,
    contentType = "application/json"
  ) {
    return new Request(URL, {
      method: "POST",
      headers: {
        "Content-Type": contentType,
      },
      body,
    });
  }

  describe("MCP origin security", () => {
    it("allows clients without an origin", () => {
      expect(
        isAllowedOrigin(null, URL)
      ).toBe(true);
    });

    it("allows same-origin requests", () => {
      expect(
        isAllowedOrigin(
          "http://localhost:3000",
          URL
        )
      ).toBe(true);
    });

    it("allows exact loopback aliases used by Next", () => {
      expect(isAllowedOrigin("http://127.0.0.1:3000", URL)).toBe(true);
      expect(isAllowedOrigin("http://[::1]:3000", URL)).toBe(true);
      expect(isAllowedOrigin("http://127.0.0.1:3138", URL)).toBe(false);
      expect(isAllowedOrigin("https://127.0.0.1:3000", URL)).toBe(false);
      expect(isAllowedOrigin("http://127.0.0.1.evil.example:3000", URL)).toBe(false);
    });

    it("rejects unknown origins", () => {
      expect(
        isAllowedOrigin(
          "https://malicious.example",
          URL
        )
      ).toBe(false);
    });

    it("rejects null browser origins", () => {
      expect(
        isAllowedOrigin("null", URL)
      ).toBe(false);
    });

    it("allows explicitly trusted origins", () => {
      expect(
        isAllowedOrigin(
          "https://trusted.example",
          URL,
          ["https://trusted.example"]
        )
      ).toBe(true);
    });

    it("rejects malformed origins", () => {
      expect(
        isAllowedOrigin("invalid", URL)
      ).toBe(false);
    });

    it("rejects deceptive domain names", () => {
      expect(
        isAllowedOrigin(
          "http://localhost:3000.evil.example",
          URL
        )
      ).toBe(false);
    });

    it("rejects origins containing paths", () => {
      expect(
        isAllowedOrigin(
          "http://localhost:3000/path",
          URL
        )
      ).toBe(false);
    });

    it("rejects unsupported protocols", () => {
      expect(
        isAllowedOrigin(
          "ftp://localhost",
          URL
        )
      ).toBe(false);
    });
  });

  describe("Request body security", () => {
    it("accepts a valid request body", async () => {
      const request = makeRequest("hello");

      const body = await readLimitedBody(
        request,
        100
      );

      expect(
        new TextDecoder().decode(body)
      ).toBe("hello");
    });

    it("accepts the exact size limit", async () => {
      const body = await readLimitedBody(
        makeRequest("12345"),
        5
      );

      expect(body.byteLength).toBe(5);
    });

    it("rejects oversized request bodies", async () => {
      await expect(
        readLimitedBody(
          makeRequest("123456"),
          5
        )
      ).rejects.toMatchObject({
        status: 413,
        code: "PAYLOAD_TOO_LARGE",
      });
    });

    it("rejects oversized Content-Length", async () => {
      const request = new Request(URL, {
        method: "POST",
        headers: {
          "Content-Length": "999999",
        },
        body: "hello",
      });

      await expect(
        readLimitedBody(request, 100)
      ).rejects.toMatchObject({
        status: 413,
      });
    });

    it("rejects invalid Content-Length", async () => {
      const request = new Request(URL, {
        method: "POST",
        headers: {
          "Content-Length": "-1",
        },
        body: "hello",
      });

      await expect(
        readLimitedBody(request, 100)
      ).rejects.toMatchObject({
        status: 400,
      });
    });

    it("counts UTF-8 bytes correctly", async () => {
      await expect(
        readLimitedBody(
          makeRequest("₹₹"),
          5
        )
      ).rejects.toMatchObject({
        status: 413,
      });
    });

    it("parses valid JSON", async () => {
      const result = await readLimitedJson(
        makeRequest('{"diet":"veg"}')
      );

      expect(result).toEqual({
        diet: "veg",
      });
    });

    it("rejects malformed JSON", async () => {
      await expect(
        readLimitedJson(
          makeRequest("{invalid")
        )
      ).rejects.toMatchObject({
        status: 400,
        code: "INVALID_JSON",
      });
    });

    it("rejects unsupported content types", async () => {
      await expect(
        readLimitedJson(
          makeRequest("hello", "text/plain")
        )
      ).rejects.toMatchObject({
        status: 415,
      });
    });

    it("rejects an empty JSON body", async () => {
      await expect(
        readLimitedJson(makeRequest(""))
      ).rejects.toMatchObject({
        status: 400,
      });
    });

    it("defines the correct security limits", () => {
      expect(MAX_MCP_BODY_BYTES).toBe(65536);

      expect(MAX_API_BODY_BYTES).toBe(16384);
    });
  });
