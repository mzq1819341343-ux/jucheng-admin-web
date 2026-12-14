import { OPS_ASSESSMENT, type OpsRow } from "@/lib/briefing";

export default function OpsAssessment({
  month,
  rows,
  missing,
}: {
  month: string;
  rows: OpsRow[];
  missing: string[];
}) {
  return (
    <>
      <h2 className="section-title">运营考核（{month}）</h2>
      <p className="page-desc">现有数据里没有{missing.join("、")}，下面如实显示暂无。</p>
      <div className="card table-wrap">
        <table className="report">
          <thead>
            <tr>
              <th>人</th>
              <th>门店</th>
              {OPS_ASSESSMENT.map((item) => <th key={item.id}>{item.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={2 + OPS_ASSESSMENT.length}>暂无</td>
              </tr>
            ) : rows.map((row) => (
              <tr key={`${row.name}-${row.store}`}>
                <td>{row.name}</td>
                <td>{row.store}</td>
                {OPS_ASSESSMENT.map((item) => <td key={item.id}>暂无</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="section-title">较差的人</h2>
      <div className="card">
        <p style={{ margin: 0 }}>暂无。{missing.join("、")}都没有数，不能把谁单独列出来。</p>
      </div>
    </>
  );
}
