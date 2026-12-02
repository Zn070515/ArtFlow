import { Button } from "../../ui/Button.js";
import { Input } from "../../ui/Input.js";
import { Select } from "../../ui/Select.js";
import { integer, isRecord, payloadRecord, records, text, type CapabilityEditorProps } from "./types.js";

type Row = Record<string, unknown>;

function roundComponents(round: Row): Row[] {
  const raw = round.ranking;
  return Array.isArray(raw) && raw.length > 0
    ? raw.filter(isRecord)
    : [{ source: "own", weight: 1 }];
}

export function CompetitionEditor({ payload, onChange }: CapabilityEditorProps) {
  const record = payloadRecord(payload);
  const rounds = records(record.rounds);
  const nodes = records(record.nodes);
  const edges = records(record.edges);
  const rubric = isRecord(record.rubric) ? record.rubric : {};
  const criteria = records(rubric.criteria);

  function updateRounds(next: Row[]): void {
    onChange({ ...record, rounds: next });
  }

  function updateRound(index: number, patch: Row): void {
    const next = [...rounds];
    next[index] = { ...rounds[index], ...patch };
    updateRounds(next);
  }

  function updateCriteria(next: Row[]): void {
    onChange({ ...record, rubric: { ...rubric, criteria: next } });
  }

  function addRound(): void {
    const existing = new Set(nodes.map((node) => text(node.key)));
    let index = rounds.length + 1;
    while (existing.has(`round-${index}`)) index += 1;
    const key = `round-${index}`;
    const roster = text(nodes.find((node) => node.type === "roster")?.key);
    const outputs = nodes.filter((node) => node.type === "output").map((node) => text(node.key));
    const lastKey = rounds.length === 0 ? roster : text(rounds[rounds.length - 1]?.key);
    const kept = edges.filter((edge) => !(text(edge.from) === lastKey && outputs.includes(text(edge.to))));
    const nextEdges = [
      ...kept,
      { from: lastKey, to: key },
      ...outputs.map((out) => ({ from: key, to: out })),
    ];
    onChange({
      ...record,
      rounds: [
        ...rounds,
        {
          key,
          label: `第 ${rounds.length + 1} 轮`,
          judgeCount: 3,
          minimumJudges: 1,
          completion: "minimum_valid",
          advanceCount: 0,
          scoringMethod: "average",
          advanceMode: "auto",
          ranking: [{ source: "own", weight: 1 }],
        },
      ],
      nodes: [...nodes, { key, type: "round" }],
      edges: nextEdges,
    });
  }

  function addComponent(roundIndex: number, source: "round" | "vote"): void {
    const round = rounds[roundIndex] ?? {};
    const components = roundComponents(round);
    const earlier = rounds.slice(0, roundIndex).map((item) => text(item.key));
    const added: Row = source === "round"
      ? { source, roundKey: earlier[0] ?? "", weight: 0.1 }
      : { source, weight: 0.1 };
    const next = [...components, added];
    // Keep the sum at 1 by taking the new weight out of the single own score.
    if (components.length === 1 && components[0]?.source === "own" && Number(components[0].weight) === 1) {
      next[0] = { ...components[0], weight: 0.9 };
    }
    updateRound(roundIndex, { ranking: next });
  }

  function updateComponent(roundIndex: number, componentIndex: number, patch: Row): void {
    const components = roundComponents(rounds[roundIndex] ?? {});
    const next = [...components];
    next[componentIndex] = { ...components[componentIndex], ...patch };
    updateRound(roundIndex, { ranking: next });
  }

  function removeComponent(roundIndex: number, componentIndex: number): void {
    const components = roundComponents(rounds[roundIndex] ?? {});
    updateRound(roundIndex, {
      ranking: components.filter((_, index) => index !== componentIndex),
    });
  }

  return (
    <div className="editor-list">
      <p className="ui-card__description">
        回合按声明顺序执行；每轮可以按权重叠加前序回合与观众投票，权重合计必须为 1。
      </p>
      {rounds.map((round, index) => {
        const components = roundComponents(round);
        const weightTotal = components.reduce((sum, item) => sum + Number(item.weight ?? 0), 0);
        const earlier = rounds.slice(0, index).map((item) => text(item.key));
        return (
          <div className="editor-row editor-row--stacked" key={index}>
            <div className="editor-row">
              <Input label={`回合 ${index + 1} 标识`} value={text(round.key)} readOnly />
              <Input
                label={`回合 ${index + 1} 名称`}
                value={text(round.label)}
                placeholder={`第 ${index + 1} 轮`}
                onChange={(event) => updateRound(index, { label: event.target.value })}
              />
              <Input
                label={`回合 ${index + 1} 评委人数`}
                type="number"
                min={1}
                value={String(integer(round.judgeCount, 1))}
                onChange={(event) => updateRound(index, { judgeCount: Number(event.target.value) })}
              />
              <Input
                label={`回合 ${index + 1} 最少有效评委`}
                type="number"
                min={1}
                value={String(integer(round.minimumJudges, 1))}
                onChange={(event) => updateRound(index, { minimumJudges: Number(event.target.value) })}
              />
            </div>
            <div className="editor-row">
              <Select
                label={`回合 ${index + 1} 晋级方式`}
                value={text(round.advanceMode, "auto")}
                onChange={(event) => updateRound(index, { advanceMode: event.target.value })}
              >
                <option value="auto">按排名自动取前 N 名</option>
                <option value="manual">现场按评委决定（手动选人）</option>
              </Select>
              {text(round.advanceMode, "auto") === "auto" ? (
                <Input
                  label={`回合 ${index + 1} 晋级人数`}
                  type="number"
                  min={0}
                  value={String(integer(round.advanceCount, 0))}
                  onChange={(event) => updateRound(index, { advanceCount: Number(event.target.value) })}
                />
              ) : (
                <p className="ui-card__description">手动模式下，现场在 Live 里勾选晋级选手。</p>
              )}
              <Select
                label={`回合 ${index + 1} 完成规则`}
                value={text(round.completion, "minimum_valid")}
                onChange={(event) => updateRound(index, { completion: event.target.value })}
              >
                <option value="minimum_valid">达到最少评委即可</option>
                <option value="full_matrix">必须全部评委提交</option>
              </Select>
              <Select
                label={`回合 ${index + 1} 计分方式`}
                value={text(round.scoringMethod, "average")}
                onChange={(event) => updateRound(index, { scoringMethod: event.target.value })}
              >
                <option value="average">平均分</option>
                <option value="drop_high_low">去掉最高最低分</option>
              </Select>
            </div>
            <h4 className="ui-card__title">回合 {index + 1} 总分构成</h4>
            {components.map((component, componentIndex) => (
              <div className="editor-row" key={componentIndex}>
                <Select
                  label={`构成 ${componentIndex + 1} 来源`}
                  value={text(component.source, "own")}
                  onChange={(event) => {
                    const source = event.target.value;
                    updateComponent(index, componentIndex, {
                      source,
                      ...(source === "round" ? { roundKey: earlier[0] ?? "" } : { roundKey: undefined }),
                    });
                  }}
                >
                  <option value="own">本轮评委分</option>
                  <option value="round">前序回合总分</option>
                  <option value="vote">观众投票占比</option>
                </Select>
                {text(component.source) === "round" ? (
                  <Select
                    label={`构成 ${componentIndex + 1} 前序回合`}
                    value={text(component.roundKey)}
                    onChange={(event) => updateComponent(index, componentIndex, { roundKey: event.target.value })}
                  >
                    {earlier.length === 0 ? <option value="">没有前序回合</option> : null}
                    {earlier.map((key) => <option key={key} value={key}>{key}</option>)}
                  </Select>
                ) : null}
                <Input
                  label={`构成 ${componentIndex + 1} 权重`}
                  type="number"
                  min={0}
                  step="0.01"
                  value={String(component.weight ?? 0)}
                  onChange={(event) => updateComponent(index, componentIndex, { weight: Number(event.target.value) })}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={component.source === "own"}
                  onClick={() => removeComponent(index, componentIndex)}
                >
                  删除
                </Button>
              </div>
            ))}
            <div className="editor-row">
              <Button
                variant="secondary"
                size="sm"
                disabled={earlier.length === 0}
                onClick={() => addComponent(index, "round")}
              >
                叠加前序回合
              </Button>
              <Button variant="secondary" size="sm" onClick={() => addComponent(index, "vote")}>
                叠加观众投票
              </Button>
            </div>
            {Math.abs(weightTotal - 1) > 1e-6 ? (
              <p className="ui-field__error" role="alert">
                权重合计 {Number(weightTotal.toFixed(2))}，必须为 1。
              </p>
            ) : null}
          </div>
        );
      })}
      <Button variant="secondary" size="sm" onClick={addRound}>
        添加回合
      </Button>
      <h3 className="ui-card__title">评分项</h3>
      {criteria.map((criterion, index) => (
        <div className="editor-row" key={index}>
          <Input
            label={`评分项 ${index + 1} 标识`}
            value={text(criterion.key)}
            onChange={(event) => {
              const next = [...criteria];
              next[index] = { ...criterion, key: event.target.value };
              updateCriteria(next);
            }}
          />
          <Input
            label={`评分项 ${index + 1} 权重`}
            type="number"
            min={0}
            step="0.01"
            value={String(criterion.weight ?? 1)}
            onChange={(event) => {
              const next = [...criteria];
              next[index] = { ...criterion, weight: Number(event.target.value) };
              updateCriteria(next);
            }}
          />
          <Input
            label={`评分项 ${index + 1} 最低分`}
            type="number"
            min={0}
            value={String(criterion.minimum ?? 0)}
            onChange={(event) => {
              const next = [...criteria];
              next[index] = { ...criterion, minimum: Number(event.target.value) };
              updateCriteria(next);
            }}
          />
          <Input
            label={`评分项 ${index + 1} 最高分`}
            type="number"
            min={1}
            value={String(criterion.maximum ?? 100)}
            onChange={(event) => {
              const next = [...criteria];
              next[index] = { ...criterion, maximum: Number(event.target.value) };
              updateCriteria(next);
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => updateCriteria(criteria.filter((_, position) => position !== index))}
          >
            删除评分项
          </Button>
        </div>
      ))}
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          updateCriteria([
            ...criteria,
            { key: `criterion-${criteria.length + 1}`, weight: 1, minimum: 0, maximum: 100 },
          ])
        }
      >
        添加评分项
      </Button>
      {record.tiePolicy === "review" ? (
        <p className="ui-card__description">同分策略：人工裁决（当前只支持这一种）。</p>
      ) : null}
    </div>
  );
}
