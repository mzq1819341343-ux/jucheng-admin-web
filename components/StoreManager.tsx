"use client";

import { useActionState, useState } from "react";
import { closeStore, createStore, renameStore } from "@/app/(console)/stores/actions";
import {
  businessLabel,
  formatStoreDate,
  nextStoreSort,
  statusText,
  type BusinessChoice,
  type StoreActionState,
  type StoreRow,
} from "@/lib/store-admin";

function ActionNote({ state }: { state: StoreActionState }) {
  if (!state) return null;
  return (
    <p className={state.ok ? "access-msg" : "error"} role="status">
      {state.message}
    </p>
  );
}

function StoreList({
  stores,
  businesses,
  canSave,
}: {
  stores: StoreRow[];
  businesses: BusinessChoice[];
  canSave: boolean;
}) {
  const [renameState, renameAction, renamePending] = useActionState(renameStore, null);
  const [closeState, closeAction, closePending] = useActionState(closeStore, null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const pending = renamePending || closePending;

  if (stores.length === 0) {
    return (
      <div className="card">
        <p className="empty">暂时没有可显示的门店。</p>
      </div>
    );
  }

  return (
    <div className="store-board">
      <ActionNote state={renameState} />
      <ActionNote state={closeState} />
      {stores.map((store) => {
        const business = businessLabel(store.businessId, businesses);
        const opened = formatStoreDate(store.createdAt);
        return (
          <section className="card store-card" key={store.id} aria-label={store.name}>
            <div className="store-card-head">
              <h2>{store.name}</h2>
              <span className={store.status === "closed" ? "store-status is-closed" : "store-status"}>{statusText(store.status)}</span>
            </div>
            {business || opened ? (
              <p className="store-meta">
                {business ? <span>{business}</span> : null}
                {business && opened ? <span> · </span> : null}
                {opened ? <span>{opened} 起</span> : null}
              </p>
            ) : null}
            {canSave ? (
              <div className="store-card-actions">
                <form action={renameAction} className="store-rename">
                  <input type="hidden" name="id" value={store.id} />
                  <div className="field">
                    <label htmlFor={`store-name-${store.id}`}>店名</label>
                    <input id={`store-name-${store.id}`} name="name" defaultValue={store.name} maxLength={40} required />
                  </div>
                  <button type="submit" className="btn" disabled={pending}>
                    保存店名
                  </button>
                </form>
                {store.status === "closed" ? null : confirmId === store.id ? (
                  <form action={closeAction} className="store-close">
                    <input type="hidden" name="id" value={store.id} />
                    <button type="submit" className="btn btn-ghost" disabled={pending}>
                      确认停用
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setConfirmId(null)} disabled={pending}>
                      取消
                    </button>
                  </form>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={() => setConfirmId(store.id)} disabled={pending}>
                    停用
                  </button>
                )}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function AddStore({ businesses, sort }: { businesses: BusinessChoice[]; sort: number }) {
  const [state, action, pending] = useActionState(createStore, null);
  const defaultBusiness = businesses.find((item) => item.id === "aihuishou")?.id ?? businesses[0]?.id ?? "";
  return (
    <section className="card" aria-label="新增门店">
      <h2 className="section-title" style={{ marginTop: 0 }}>
        新增门店
      </h2>
      <form action={action}>
        <div className="form-row">
          <div className="field">
            <label htmlFor="new-store-name">店名</label>
            <input id="new-store-name" name="name" maxLength={40} required placeholder="如：石河子北店" />
          </div>
          <div className="field">
            <label htmlFor="new-store-business">所属业务</label>
            <select id="new-store-business" name="business" defaultValue={defaultBusiness}>
              {businesses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="new-store-status">状态</label>
            <select id="new-store-status" name="status" defaultValue="active">
              <option value="active">营业中</option>
              <option value="coming_soon">即将开业</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="new-store-sort">排序</label>
            <input id="new-store-sort" name="sort" inputMode="numeric" defaultValue={String(sort)} />
          </div>
        </div>
        <button type="submit" className="btn" disabled={pending || businesses.length === 0}>
          新增门店
        </button>
        <ActionNote state={state} />
      </form>
    </section>
  );
}

export default function StoreManager({
  canSave,
  notice,
  stores,
  businesses,
}: {
  canSave: boolean;
  notice: string | null;
  stores: StoreRow[];
  businesses: BusinessChoice[];
}) {
  return (
    <>
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      <StoreList stores={stores} businesses={businesses} canSave={canSave} />
      {canSave ? <AddStore businesses={businesses} sort={nextStoreSort(stores)} /> : null}
      <p className="page-desc">停用不是删除。停用之后，以前的账还留在报表和工资里。</p>
    </>
  );
}
