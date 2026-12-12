import StoreManager from "@/components/StoreManager";
import { getCurrentUser, getStoreBoard } from "@/lib/data";
import { STORE_FORBIDDEN } from "@/lib/store-admin";

export const dynamic = "force-dynamic";

export default async function StoresPage() {
  const user = await getCurrentUser();
  const owner = user.role === "owner";
  const board = owner ? await getStoreBoard(user) : null;

  return (
    <main className="container">
      <div className="eyebrow">
        <span className="en">STORES</span>
        <span className="eyebrow-cn">门店</span>
      </div>
      <h1 className="page-title">门店</h1>
      <p className="page-desc">
        {owner
          ? "新增门店、修改店名，或停用不再营业的门店。"
          : STORE_FORBIDDEN}
        {user.demo ? " 当前为演示，不能保存。" : ""}
      </p>
      {owner && board ? (
        <StoreManager
          canSave={board.canSave}
          notice={board.notice}
          stores={board.stores}
          businesses={board.businesses}
        />
      ) : (
        <div className="card">
          <p className="empty">{STORE_FORBIDDEN}</p>
        </div>
      )}
    </main>
  );
}
