import { afterEach, describe, expect, it, vi } from "vitest";
import { createKit, WebMCPKit } from "../core.js";
import type { WebMCPToolDefinition } from "../types.js";

const tool = {
  name: "hello",
  description: "Hello tool",
  inputSchema: { type: "object" as const },
  handler: () => "hi",
};

function modernStub() {
  const registered: any[] = [];
  const signals: AbortSignal[] = [];
  return {
    registered,
    signals,
    context: {
      registerTool: async (definition: any, options: any) => {
        registered.push(definition);
        signals.push(options.signal);
      },
    },
  };
}

function legacyStub() {
  return {
    registerTool: vi.fn(),
    unregisterTool: vi.fn(),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("Chrome WebMCP detection: document.modelContext first", () => {
  it("uses document.modelContext and leaves navigator.modelContext untouched when both exist", async () => {
    const modern = modernStub();
    const legacy = legacyStub();
    vi.stubGlobal("document", { modelContext: modern.context });
    vi.stubGlobal("navigator", { modelContext: legacy });
    expect(WebMCPKit.isAvailable()).toBe(true);
    const kit = createKit({ prefix: "demo" });
    kit.register(tool);
    await kit.ready();
    expect(modern.registered).toHaveLength(1);
    expect(modern.registered[0].name).toBe("demo.hello");
    expect(legacy.registerTool).not.toHaveBeenCalled();
    kit.unregister("hello");
    expect(modern.signals[0].aborted).toBe(true);
    expect(legacy.unregisterTool).not.toHaveBeenCalled();
    kit.register(tool);
    await kit.ready();
    kit.unregisterAll();
    expect(modern.signals[1].aborted).toBe(true);
    expect(legacy.unregisterTool).not.toHaveBeenCalled();
  });

  it("prefers document.modelContext when the navigator API is also present (default registration)", async () => {
    const modern = modernStub();
    const legacy = legacyStub();
    vi.stubGlobal("document", { modelContext: modern.context });
    vi.stubGlobal("navigator", { modelContext: legacy });
    const kit = createKit();
    kit.register(tool);
    await kit.ready();
    expect(modern.registered.map((value) => value.name)).toEqual(["hello"]);
    expect(typeof modern.registered[0].execute).toBe("function");
    expect(legacy.registerTool).not.toHaveBeenCalled();
  });
});

describe("Chrome WebMCP detection: navigator.modelContext fallback", () => {
  it("falls back when document exists without modelContext", async () => {
    const legacy = legacyStub();
    vi.stubGlobal("document", {});
    vi.stubGlobal("navigator", { modelContext: legacy });
    expect(WebMCPKit.isAvailable()).toBe(true);
    const kit = createKit({ prefix: "demo" });
    kit.register(tool);
    await kit.ready();
    expect(legacy.registerTool).toHaveBeenCalledOnce();
    expect(legacy.registerTool.mock.calls[0][0].name).toBe("demo.hello");
    kit.unregister("hello");
    expect(legacy.unregisterTool).toHaveBeenCalledWith("demo.hello");
  });

  it("falls back when document.modelContext lacks registerTool", async () => {
    const legacy = legacyStub();
    vi.stubGlobal("document", { modelContext: {} });
    vi.stubGlobal("navigator", { modelContext: legacy });
    expect(WebMCPKit.isAvailable()).toBe(true);
    const kit = createKit();
    kit.register(tool);
    await kit.ready();
    expect(legacy.registerTool).toHaveBeenCalledOnce();
    kit.unregisterAll();
    expect(legacy.unregisterTool).toHaveBeenCalledWith("hello");
  });

  it("falls back when document is undefined", async () => {
    const legacy = legacyStub();
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", { modelContext: legacy });
    expect(WebMCPKit.isAvailable()).toBe(true);
    const kit = createKit();
    kit.register(tool);
    await kit.ready();
    expect(legacy.registerTool).toHaveBeenCalledOnce();
  });

  it("does not fall back when browserAdapter is none", async () => {
    const legacy = legacyStub();
    vi.stubGlobal("document", {});
    vi.stubGlobal("navigator", { modelContext: legacy });
    const kit = createKit({ browserAdapter: "none" });
    kit.register(tool);
    await kit.ready();
    expect(legacy.registerTool).not.toHaveBeenCalled();
    kit.unregisterAll();
    expect(legacy.unregisterTool).not.toHaveBeenCalled();
  });
});

describe("Chrome WebMCP detection: unavailable", () => {
  it("reports unavailable and registers locally when neither API exists", async () => {
    vi.stubGlobal("document", {});
    vi.stubGlobal("navigator", {});
    expect(WebMCPKit.isAvailable()).toBe(false);
    const kit = createKit();
    kit.register(tool);
    await expect(kit.ready()).resolves.toBeUndefined();
    expect(await kit.invoke("hello", {})).toBe("hi");
    kit.unregisterAll();
    expect(kit.getTools()).toEqual([]);
  });

  it("is safe in non-browser environments where document and navigator are undefined", async () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    expect(WebMCPKit.isAvailable()).toBe(false);
    const kit = createKit();
    kit.register(tool);
    await expect(kit.ready()).resolves.toBeUndefined();
    expect(kit.getTools().map((value) => value.name)).toEqual(["hello"]);
  });

  it("treats a navigator.modelContext without unregisterTool as unavailable", () => {
    vi.stubGlobal("document", {});
    vi.stubGlobal("navigator", { modelContext: { registerTool: vi.fn() } });
    expect(WebMCPKit.isAvailable()).toBe(false);
  });
});

describe("explicit Tool property extraction from getTools()", () => {
  /** Native-style Tool interface instance: prototype getters, nothing enumerable. */
  class NativeTool {
    readonly #name: string;
    readonly #handler: WebMCPToolDefinition["handler"];
    constructor(name: string, handler: WebMCPToolDefinition["handler"]) {
      this.#name = name;
      this.#handler = handler;
    }
    get name() {
      return this.#name;
    }
    get description() {
      return "Native description";
    }
    get inputSchema() {
      return { type: "object" as const };
    }
    get handler() {
      return this.#handler;
    }
    get title() {
      return "Native title";
    }
    get annotations() {
      return { readOnlyHint: true };
    }
  }

  it("demonstrates that JSON.stringify and spread lose prototype-getter members", () => {
    const native = new NativeTool("native", () => "x");
    expect(JSON.stringify(native)).toBe("{}");
    expect({ ...native }).toEqual({});
    expect(Object.keys(native)).toEqual([]);
    expect(native.name).toBe("native");
  });

  it("returns explicit properties from prototype-getter Tool instances", async () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    const handler = vi.fn(() => "native-result");
    const native = new NativeTool("native", handler);
    const kit = createKit();
    kit.register(native as unknown as WebMCPToolDefinition);
    const [copy] = kit.getTools();
    expect(copy.name).toBe("native");
    expect(copy.description).toBe("Native description");
    expect(copy.inputSchema).toEqual({ type: "object" });
    expect(copy.title).toBe("Native title");
    expect(copy.annotations).toEqual({ readOnlyHint: true });
    expect(typeof copy.handler).toBe("function");
    expect(JSON.parse(JSON.stringify({ name: copy.name }))).toEqual({
      name: "native",
    });
    expect({ ...copy }.name).toBe("native");
    expect(await copy.handler({})).toBe("native-result");
  });

  it("returns explicit properties from non-enumerable Tool members", () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    const hidden: Record<string, unknown> = {};
    const values: Record<string, unknown> = {
      name: "hidden",
      description: "Hidden description",
      inputSchema: { type: "object" },
      handler: () => "hidden-result",
    };
    for (const [key, value] of Object.entries(values))
      Object.defineProperty(hidden, key, { value, enumerable: false });
    expect(JSON.stringify(hidden)).toBe("{}");
    expect({ ...hidden }).toEqual({});
    const kit = createKit();
    kit.register(hidden as unknown as WebMCPToolDefinition);
    const [copy] = kit.getTools();
    expect(copy.name).toBe("hidden");
    expect(copy.description).toBe("Hidden description");
    expect(copy.inputSchema).toEqual({ type: "object" });
    expect(Object.keys(copy).sort()).toEqual(
      ["description", "handler", "inputSchema", "name"].sort(),
    );
  });

  it("keeps plain registered tools unchanged in getTools()", () => {
    vi.stubGlobal("document", undefined);
    vi.stubGlobal("navigator", undefined);
    const kit = createKit({ prefix: "demo" });
    kit.register({ ...tool, title: "Plain" });
    const [copy] = kit.getTools();
    expect(copy.name).toBe("demo.hello");
    expect(copy.title).toBe("Plain");
    expect(copy.description).toBe("Hello tool");
    expect(kit.getTool("hello")).not.toBe(copy);
    expect(kit.getTool("hello")?.name).toBe("demo.hello");
  });
});
