import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOOR_GROUP_NAME } from "./store-catalog.ts";
import {
  STORE_DUPLICATE,
  STORE_NAME_UNCHANGED,
  STORE_SAVE_FAILED,
  STORE_SAVE_UNAVAILABLE,
  allocateStoreId,
  demoStoreRows,
  interpretStoreRead,
  interpretStoreWrite,
  isMissingStoreColumn,
  matchStoreScope,
  openStoreOptions,
  parseCloseStore,
  parseCreateStore,
  parseRenameStore,
} from "./store-admin.ts";

const ROWS = [
  { id: "wanda", name: "石河子万达店", businessId: "aihuishou", status: "active" as const, sort: 1, createdAt: null },
  { id: "friendship", name: "石河子友谊商厦店", businessId: "aihuishou", status: "active" as const, sort: 2, createdAt: null },
];

describe("store read stays safe before the new fields exist", () => {
  it("keeps the current stores when the new fields cannot be read", () => {
    const read = interpretStoreRead(
      { data: null, error: { code: "PGRST204", message: "Could not find the 'status' column of 'stores' in the schema cache" } },
      { data: [{ id: "wanda", name: "石河子万达店" }, { id: "friendship", name: "石河子友谊商厦店" }, { id: "x", name: DOOR_GROUP_NAME }], error: null },
    );
    assert.equal(read.columnsReady, false);
    assert.deepEqual(read.rows.map((row) => row.name), ["石河子万达店", "石河子友谊商厦店"]);
    assert.equal(read.rows.every((row) => row.status === null), true);
  });

  it("does not treat a failed read as an empty successful roster", () => {
    const read = interpretStoreRead({ data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } }, { data: null, error: { message: "timeout" } });
    assert.deepEqual(read.rows, []);
    assert.equal(read.columnsReady, false);
  });

  it("marks the fields ready only when the wider read returns rows", () => {
    const read = interpretStoreRead(
      {
        data: [{ id: "wanda", name: "石河子万达店", business_id: "aihuishou", status: "active", sort: 1, created_at: "2026-01-02T00:00:00Z" }],
        error: null,
      },
      null,
    );
    assert.equal(read.columnsReady, true);
    assert.equal(read.rows[0]?.status, "active");
    assert.equal(read.rows[0]?.businessId, "aihuishou");
  });

  it("detects a missing column without treating every error as missing", () => {
    assert.equal(isMissingStoreColumn({ code: "42703", message: "column status does not exist" }), true);
    assert.equal(isMissingStoreColumn({ code: "23505", message: "duplicate key" }), false);
  });
});

describe("store writes never count as saved without a returned row", () => {
  it("reports that saving is unavailable when permission is denied", () => {
    const result = interpretStoreWrite({ data: [], error: { code: "42501", message: "new row violates row-level security policy" } });
    assert.deepEqual(result, { ok: false, message: STORE_SAVE_UNAVAILABLE });
  });

  it("does not treat an empty result as success", () => {
    const result = interpretStoreWrite({ data: [], error: null });
    assert.equal(result?.ok, false);
    if (result && !result.ok) assert.equal(result.message, STORE_SAVE_UNAVAILABLE);
  });

  it("accepts a returned row", () => {
    const result = interpretStoreWrite({ data: [{ id: "s1", name: "石河子北店" }], error: null });
    assert.equal(result?.ok, true);
  });

  it("reports a duplicate without saying it was saved", () => {
    const result = interpretStoreWrite({ data: null, error: { code: "23505", message: "duplicate key value" } });
    assert.deepEqual(result, { ok: false, message: STORE_DUPLICATE });
  });
});

describe("store edits", () => {
  it("rejects the door group and a blank name", () => {
    const door = parseCreateStore({
      name: "石河子－聚成云上门组",
      businessId: "aihuishou",
      status: "active",
      sort: "3",
      businesses: ["aihuishou"],
      rows: ROWS,
    });
    assert.equal(door.ok, false);
    const blank = parseCreateStore({
      name: "  ",
      businessId: "aihuishou",
      status: "active",
      sort: "",
      businesses: ["aihuishou"],
      rows: ROWS,
    });
    assert.equal(blank.ok, false);
  });

  it("creates a store with the next sort and refuses a duplicate name", () => {
    const created = parseCreateStore({
      name: "石河子北店",
      businessId: "aihuishou",
      status: "coming_soon",
      sort: "",
      businesses: ["aihuishou"],
      rows: ROWS,
    });
    assert.equal(created.ok, true);
    if (created.ok) assert.equal(created.value.sort, 3);
    const dup = parseCreateStore({
      name: "石河子万达店",
      businessId: "aihuishou",
      status: "active",
      sort: "4",
      businesses: ["aihuishou"],
      rows: ROWS,
    });
    assert.equal(dup.ok, false);
  });

  it("renames without a write when the name is unchanged, and closes without deleting", () => {
    const same = parseRenameStore({ id: "wanda", name: "石河子万达店", rows: ROWS });
    assert.equal(same.ok, true);
    if (same.ok && "unchanged" in same) assert.equal(same.message, STORE_NAME_UNCHANGED);
    const renamed = parseRenameStore({ id: "wanda", name: "石河子万达广场店", rows: ROWS });
    assert.equal(renamed.ok, true);
    if (renamed.ok && "value" in renamed) assert.equal(renamed.value.name, "石河子万达广场店");
    const closed = parseCloseStore({ id: "friendship", rows: ROWS });
    assert.deepEqual(closed, { ok: true, id: "friendship" });
    const missing = parseCloseStore({ id: "nope", rows: ROWS });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.message, STORE_SAVE_FAILED);
  });

  it("hides closed stores from pickers and never offers the door group", () => {
    const options = openStoreOptions([
      ...ROWS,
      { id: "north", name: "石河子北店", businessId: "aihuishou", status: "closed", sort: 3, createdAt: null },
      { id: "door", name: DOOR_GROUP_NAME, businessId: null, status: "active", sort: 4, createdAt: null },
    ]);
    assert.deepEqual(options.map((store) => store.id), ["wanda", "friendship"]);
  });

  it("allocates an id that is not already used", () => {
    assert.equal(allocateStoreId(["wanda"], () => "aaaa"), "saaaa");
    const taken = allocateStoreId(["saaaa"], () => "aaaa");
    assert.notEqual(taken, "saaaa");
    assert.match(taken, /^s/);
  });
});

describe("salary import still recognizes the two stores", () => {
  it("maps the existing wordings before any new store name", () => {
    assert.equal(matchStoreScope("wanda", []), "wanda");
    assert.equal(matchStoreScope("万达", []), "wanda");
    assert.equal(matchStoreScope("石河子万达店", []), "wanda");
    assert.equal(matchStoreScope("friendship", []), "friendship");
    assert.equal(matchStoreScope("友谊商厦", []), "friendship");
    assert.equal(matchStoreScope(DOOR_GROUP_NAME, []), null);
  });

  it("matches a new store by its exact name without stealing 万达", () => {
    const stores = [
      { id: "wanda", name: "石河子万达店" },
      { id: "north", name: "万达新城" },
    ];
    assert.equal(matchStoreScope("万达新城", stores), "north");
    assert.equal(matchStoreScope("万达", stores), "wanda");
    assert.equal(matchStoreScope("石河子万达店", stores), "wanda");
  });
});

describe("demo roster", () => {
  it("shows the two known stores and not the door group", () => {
    const names = demoStoreRows().map((row) => row.name);
    assert.deepEqual(names, ["石河子万达店", "石河子友谊商厦店"]);
    assert.equal(names.includes(DOOR_GROUP_NAME), false);
  });
});
