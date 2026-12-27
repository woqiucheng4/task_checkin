import { createRequire } from "node:module";
import { expect, it } from "vitest";
import {
  CloudBaseRepository,
  type CloudDatabase,
} from "../../src/infrastructure/cloudbase-repository.js";

const require = createRequire(
  new URL("../../cloudfunctions/coreApi/package.json", import.meta.url),
);
const cloud = require("wx-server-sdk") as {
  init(options: { env: string }): void;
  database(): CloudDatabase;
};
const { Db } = require("@cloudbase/database") as { Db: { reqClass: unknown } };

const audit = {
  id: "audit-serial",
  action: "TRANSACTION_TEST",
  actorAccountId: "account-test",
  createdAt: "2026-11-03T00:00:00.000Z",
  metadata: {},
  requestId: "transaction-test-request",
  resourceId: "resource-test",
  resourceType: "TEST",
  tenantScope: { kind: "PLATFORM" as const },
};

async function withTransport(
  work: (repository: CloudBaseRepository, state: TransportState) => Promise<void>,
  failureCode?: string,
) {
  cloud.init({ env: "transaction-contract-no-network" });
  const database = cloud.database();
  const original = Db.reqClass;
  const state: TransportState = { active: 0, maxActive: 0, busy: 0, actions: [] };
  const activeTransactions = new Set<string>();
  let sequence = 0;
  Db.reqClass = class {
    async send(action: string, params?: { transactionId?: string; data?: string[] }) {
      state.actions.push(action);
      if (action === "database.startTransaction") return { transactionId: `tx-${++sequence}` };
      if (action === "database.commitTransaction" || action === "database.abortTransaction")
        return {};
      if (!["database.getDocument", "database.insertDocument"].includes(action))
        throw new Error(`Unexpected SDK operation ${action}`);
      const id = params?.transactionId;
      if (id && activeTransactions.has(id)) {
        state.busy += 1;
        return {
          code: "DATABASE_TRANSACTION_FAIL",
          message: "TransactionBusy: transaction request error",
        };
      }
      if (id) activeTransactions.add(id);
      state.active += 1;
      state.maxActive = Math.max(state.maxActive, state.active);
      try {
        await new Promise<void>((resolve) => setImmediate(resolve));
        if (failureCode)
          return { code: failureCode, message: `${failureCode}: transaction request failed` };
        if (action === "database.getDocument") return { data: { list: [] } };
        const record = JSON.parse(params?.data?.[0] || "null") as { _id: string };
        return { data: { insertedIds: [record._id] } };
      } finally {
        state.active -= 1;
        if (id) activeTransactions.delete(id);
      }
    }
  };
  try {
    await work(new CloudBaseRepository(database), state);
  } finally {
    Db.reqClass = original;
  }
}

interface TransportState {
  active: number;
  maxActive: number;
  busy: number;
  actions: string[];
}

it("serializes parallel reads, queries and writes inside one real SDK transaction", async () => {
  await withTransport(async (repository, state) => {
    await expect(
      repository.transaction((tx) =>
        Promise.all([
          tx.query("submissions", { assignmentId: "first" }),
          tx.query("submissions", { assignmentId: "second" }),
          tx.read("accounts", "missing"),
          tx.insert("auditLogs", audit),
        ]),
      ),
    ).resolves.toEqual([[], [], undefined, audit]);
    expect(state.busy).toBe(0);
    expect(state.maxActive).toBe(1);
    expect(state.actions.at(-1)).toBe("database.commitTransaction");
  });
});

it("keeps ordinary reads and independent transactions concurrent", async () => {
  await withTransport(async (repository, state) => {
    await Promise.all([repository.query("submissions"), repository.query("submissions")]);
    expect(state.maxActive).toBe(2);
    state.maxActive = 0;
    await Promise.all([
      repository.transaction((tx) => tx.query("submissions")),
      repository.transaction((tx) => tx.query("submissions")),
    ]);
    expect(state.maxActive).toBe(2);
    expect(state.busy).toBe(0);
  });
});

it("aborts after a failed operation without dispatching queued audit writes", async () => {
  await withTransport(async (repository, state) => {
    await expect(
      repository.transaction((tx) =>
        Promise.all([tx.query("submissions"), tx.insert("auditLogs", audit)]),
      ),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(state.actions).not.toContain("database.insertDocument");
    expect(state.actions.at(-1)).toBe("database.abortTransaction");
  }, "DATABASE_TRANSACTION_FAIL");
});

it("still distinguishes an actual transaction conflict from a transaction failure", async () => {
  await withTransport(async (repository) => {
    await expect(repository.transaction((tx) => tx.query("submissions"))).rejects.toMatchObject({
      code: "CONFLICT",
    });
  }, "DATABASE_TRANSACTION_CONFLICT");
});
