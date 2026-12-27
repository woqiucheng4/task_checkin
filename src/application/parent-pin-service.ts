import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { ActorContext, ParentPinCredential } from "../domain/model.js";
import { AccessPolicy } from "../domain/policy.js";
import { DomainError } from "../shared/errors.js";
import type { ApplicationDependencies, ReadRepository, Repository } from "./ports.js";

export const PARENT_PIN_ACTIONS = [
  "GET_PARENT_PIN_STATUS",
  "SET_PARENT_PIN",
  "VERIFY_PARENT_PIN",
  "CHANGE_PARENT_PIN",
  "RESET_PARENT_PIN",
] as const;
export type ParentPinAction = (typeof PARENT_PIN_ACTIONS)[number];
export interface CurrentWechatIdentity {
  confirm(code: string, callerAppId: string | undefined, openId: string): Promise<void>;
}
export interface PinGrant {
  token: string;
  expiresAt: string;
  recoveryCode?: string;
}
const TOKEN_MS = 5 * 60_000;
const LOCK_MS = 15 * 60_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const credentialId = (accountId: string, familyId: string) =>
  hash(JSON.stringify([accountId, familyId]));
const pinHash = (pin: string, salt: string) => scryptSync(pin, salt, 32).toString("hex");
const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export class ParentPinService {
  constructor(
    private readonly dependencies: ApplicationDependencies,
    private readonly identity?: CurrentWechatIdentity,
  ) {}

  private async scope(repository: ReadRepository, actor: ActorContext, childId: unknown) {
    const policy = new AccessPolicy(repository);
    const guardian = await policy.requireChildScope(actor, childId);
    await policy.requireFamilyRole(actor, guardian.familyId);
    if ((await repository.read("families", guardian.familyId))?.status !== "ACTIVE")
      throw new DomainError("FORBIDDEN", "家庭已停用");
    return guardian;
  }

  async authorize<T>(
    actor: ActorContext,
    childId: unknown,
    token: unknown,
    work: (repository: Repository) => Promise<T>,
  ): Promise<T> {
    return this.dependencies.repository.transaction(async (tx) => {
      const guardian = await this.scope(tx, actor, childId);
      const credential = await tx.read(
        "parentPinCredentials",
        credentialId(actor.accountId, guardian.familyId),
      );
      const scoped: Repository = {
        read: tx.read.bind(tx),
        query: tx.query.bind(tx),
        transaction: (run) => run(tx),
      };
      // Until a guardian opts in, existing review flows need no PIN.
      if (!credential && token === undefined) return work(scoped);
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
        throw new DomainError("PIN_REQUIRED", "请先输入家长 PIN");
      const grant = await tx.read("parentPinAuthorizations", hash(token));
      if (
        !grant ||
        grant.accountId !== actor.accountId ||
        grant.familyId !== guardian.familyId ||
        grant.childId !== childId
      )
        throw new DomainError("PIN_REQUIRED", "请为当前孩子重新验证家长 PIN");
      if (
        !credential ||
        credential.version !== grant.version ||
        !(Date.parse(grant.expiresAt) > Date.parse(this.dependencies.clock.now()))
      )
        throw new DomainError("PIN_EXPIRED", "家长验证已过期，请重新输入 PIN");
      // Same transaction as the protected read/write/replay: rotation or guardian
      // withdrawal cannot race an authorization check outside this transaction.
      return work(scoped);
    });
  }

  async execute(
    actor: ActorContext,
    action: ParentPinAction,
    input: Readonly<Record<string, unknown>>,
    requestId: string | undefined,
    callerAppId?: string,
  ): Promise<unknown> {
    const guardian = await this.scope(this.dependencies.repository, actor, input.childId);
    const id = credentialId(actor.accountId, guardian.familyId);
    if (action === "GET_PARENT_PIN_STATUS") {
      const credential = await this.dependencies.repository.read("parentPinCredentials", id);
      return { configured: !!credential };
    }
    if (!requestId) throw new DomainError("INVALID_COMMAND", "缺少请求标识");
    const operationId = hash(JSON.stringify([actor.accountId, requestId]));
    if (await this.dependencies.repository.read("parentPinOperations", operationId))
      throw new DomainError(
        "PIN_RETRY_REQUIRED",
        "该验证请求已处理，请重新验证；恢复码未保存可用原 PIN 在设置中重新生成",
      );
    requirePin(input.pin);
    if (action === "CHANGE_PARENT_PIN" || action === "RESET_PARENT_PIN") {
      if (!this.identity)
        throw new DomainError("IDENTITY_NOT_CONFIGURED", "当前微信身份确认尚未配置，请联系管理员");
      if (typeof input.loginCode !== "string" || !input.loginCode.trim())
        throw new DomainError("INVALID_INPUT", "请重新确认当前微信账号");
      const account = await this.dependencies.repository.read("accounts", actor.accountId);
      if (!account) throw new DomainError("UNAUTHORIZED", "账号不存在");
      await this.identity.confirm(input.loginCode, callerAppId, account.openId);
    }
    const outcome = await this.dependencies.repository.transaction(async (tx) => {
      const currentScope = await this.scope(tx, actor, input.childId);
      if (currentScope.familyId !== guardian.familyId)
        throw new DomainError("FORBIDDEN", "孩子的家庭授权已变化，请重新进入");
      if (await tx.read("parentPinOperations", operationId))
        return {
          error: { code: "PIN_RETRY_REQUIRED" as const, message: "请求已处理，请重新验证" },
        };
      const current = await tx.read("parentPinCredentials", id);
      const now = this.dependencies.clock.now();
      const instant = Date.parse(now);
      if (action === "SET_PARENT_PIN" && current)
        throw new DomainError("ALREADY_EXISTS", "已设置家长 PIN，请验证或进入设置修改");
      if (action !== "SET_PARENT_PIN" && !current)
        throw new DomainError("PIN_REQUIRED", "请先设置家长 PIN");
      if (current && Date.parse(current.lockedUntil) > instant)
        throw new DomainError("PIN_LOCKED", "尝试次数过多，请 15 分钟后再试");
      await tx.insert("parentPinOperations", {
        id: operationId,
        accountId: actor.accountId,
        action,
        createdAt: now,
      });
      if (current) {
        let valid = false;
        if (action === "RESET_PARENT_PIN")
          valid =
            typeof input.recoveryCode === "string" &&
            same(hash(input.recoveryCode.trim()), current.recoveryHash);
        else {
          const supplied = action === "CHANGE_PARENT_PIN" ? input.oldPin : input.pin;
          valid =
            typeof supplied === "string" &&
            /^[0-9]{6}$/.test(supplied) &&
            same(pinHash(supplied, current.salt), current.pinHash);
        }
        if (!valid) {
          const failedAttempts = current.failedAttempts + 1;
          await tx.update("parentPinCredentials", id, {
            failedAttempts: failedAttempts >= 5 ? 0 : failedAttempts,
            lockedUntil: failedAttempts >= 5 ? new Date(instant + LOCK_MS).toISOString() : "",
            updatedAt: now,
          });
          // Return, then throw after commit. Throwing in this transaction would
          // roll back the brute-force counter and consumed operation marker.
          return {
            error: {
              code: failedAttempts >= 5 ? ("PIN_LOCKED" as const) : ("PIN_INVALID" as const),
              message:
                failedAttempts >= 5
                  ? "尝试次数过多，请 15 分钟后再试"
                  : "PIN 或恢复码不正确，请重试",
            },
          };
        }
      }
      let credential: ParentPinCredential;
      let recoveryCode: string | undefined;
      if (action === "VERIFY_PARENT_PIN") {
        credential = await tx.update("parentPinCredentials", id, {
          failedAttempts: 0,
          lockedUntil: "",
          updatedAt: now,
        });
      } else {
        recoveryCode = randomBytes(24).toString("hex");
        const salt = randomBytes(16).toString("hex");
        const record: ParentPinCredential = {
          id,
          accountId: actor.accountId,
          familyId: guardian.familyId,
          salt,
          pinHash: pinHash(input.pin as string, salt),
          recoveryHash: hash(recoveryCode),
          version: (current?.version ?? 0) + 1,
          failedAttempts: 0,
          lockedUntil: "",
          createdAt: current?.createdAt ?? now,
          updatedAt: now,
        };
        credential = current
          ? await tx.update("parentPinCredentials", id, record)
          : await tx.insert("parentPinCredentials", record);
      }
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(instant + TOKEN_MS).toISOString();
      await tx.insert("parentPinAuthorizations", {
        id: hash(token),
        accountId: actor.accountId,
        familyId: guardian.familyId,
        childId: guardian.childId,
        version: credential.version,
        createdAt: now,
        expiresAt,
      });
      return { grant: { token, expiresAt, ...(recoveryCode ? { recoveryCode } : {}) } };
    });
    // InMemoryRepository clones values, so carry a plain error code/message.
    if (outcome.error) throw new DomainError(outcome.error.code, outcome.error.message);
    return outcome.grant;
  }
}

function requirePin(value: unknown): asserts value is string {
  if (typeof value !== "string" || !/^[0-9]{6}$/.test(value))
    throw new DomainError("INVALID_INPUT", "PIN 必须是 6 位数字");
}
