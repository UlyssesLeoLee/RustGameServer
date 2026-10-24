/**
 * graph.test.ts — 图核心 + 因果分支 单元测试 (vitest)
 *
 * 覆盖 spec `canonical_engineering_model.queries` 要求的图查询原语:
 *   - buildIndex: 丢弃指向不存在节点的边 / sourceId 为空的边, designedOnlyEdges 单独索引
 *   - getNode / getEdge / neighbors / inEdges / outEdges
 *   - ancestors / descendants / subgraph / findPath / findCycles / findImpactSubgraph
 *   - dependencyPaths / containerChildren / containerPath / roomNodes
 *
 * 同时补 `src/sim/causal.ts` 的 A/B 分支 (首次分歧 / 结构差分 / 终态差分 / 结论判定)
 * 与 `src/sim/engine.ts` 的扩展分支 (护栏合取 / 熔断 / 补偿 / 干预重写)。
 * 目的是让**全局**覆盖率门禁 (statements ≥ 90 / branches ≥ 80 / functions ≥ 85 / lines ≥ 90)
 * 真正达标 —— 图查询是 3D/4D/5D 空间投影与因果追溯的地基, 不能只靠 mock 凑数。
 */

import { describe, it, expect } from 'vitest';
import {
  buildIndex, getNode, getEdge, neighbors, inEdges, outEdges,
  ancestors, descendants, subgraph, findPath, findCycles, findImpactSubgraph,
  dependencyPaths, containerChildren, containerPath, roomNodes,
} from '../../src/core/graph';
import { runBranch, canonicalEquality } from '../../src/sim/causal';
import {
  runSimulation, canonicalTrace, evaluateGuard, applyInterventions,
  type ScenarioGraph, type SimNode, type SimEdge,
} from '../../src/sim/engine';
import type {
  ArchitectureModel, CausalRule, Container, GraphEdge, GraphNode, GraphPort, Intervention,
} from '../../src/core/types';

/* ── 最小真实模型 (用 buildIndex 从 ArchitectureModel 构造, 不用 mock) ── */

/** properties.crate 决定 roomNodes 的归属; 不传 crate 则故意留空, 验证 name 兜底分支 */
const mkNode = (id: string, name: string, crate?: string): GraphNode => ({
  id, kind: 'Service', name, qualifiedName: `demo::${name}`, role: '',
  domainId: 'Core', parentId: null, portIds: [],
  properties: crate ? { crate } : {},
  verification: 'Designed', evidenceIds: [],
});

const mkEdge = (id: string, sourceId: string | null, targetId: string | null): GraphEdge => ({
  id, sourceId, targetId, sourcePortId: null, targetPortId: null,
  type: 'grpc-call', directed: true, guardId: null, properties: {},
  verification: 'Implemented', evidenceIds: [],
});

const mkContainer = (
  id: string, kind: Container['kind'], name: string,
  parentId: string | null, childrenIds: string[], properties?: Record<string, unknown>,
): Container => ({ id, kind, name, parentId, childrenIds, properties });

/**
 * 最小图 (节点 id 与 src/sim/engine.ts 的 ScenarioGraph 对齐, 便于 A/B 分支复用):
 *   n1 → n2 → n3        链
 *   n1 → n4             分叉
 *   n7 → n7             自环
 *   n5 → n6 → n5        环
 *   n1 → nGhost         指向不存在节点 → 必须被丢弃
 *   null → n2 / n1 → null  端点为空 → 必须被丢弃
 *   designedOnlyEdges: n1 → n5 (单独索引, 但同样进图)
 */
const mkModel = (): ArchitectureModel => ({
  meta: {
    schemaVersion: '1.0.0', subject: 'graph-unit-test', repo: null,
    revision: 'test-rev', shortRevision: 'test-rev', branch: 'test',
    capturedAt: '', generator: 'test', generatedFiles: [], honestyNotice: '',
  },
  counts: {},
  containers: [
    mkContainer('cSys', 'System', 'sys', null, ['cFloor']),
    mkContainer('cFloor', 'Floor', 'floor-1', 'cSys', ['cRoomA', 'cRoomB', 'cRoomC']),
    mkContainer('cRoomA', 'Room', 'room-a', 'cFloor', [], { crate: 'crate-core' }),
    // 没有 crate 属性 → roomNodes 必须回退到 room.name (这里名字故意等于 crate-data)
    mkContainer('cRoomB', 'Room', 'crate-data', 'cFloor', []),
    // childrenIds 指向不存在的容器 → 必须被过滤掉
    mkContainer('cRoomC', 'Room', 'room-c', 'cFloor', ['cMissing'], { crate: 'crate-data' }),
  ],
  nodes: [
    mkNode('n1', 'alpha', 'crate-core'),
    mkNode('n2', 'beta', 'crate-core'),
    mkNode('n3', 'gamma', 'crate-data'),
    mkNode('n4', 'delta', 'crate-data'),
    mkNode('n5', 'epsilon', 'crate-core'),
    mkNode('n6', 'zeta', 'crate-core'),
    mkNode('n7', 'sigma'),
  ],
  edges: [
    mkEdge('e12', 'n1', 'n2'),
    mkEdge('e23', 'n2', 'n3'),
    mkEdge('e14', 'n1', 'n4'),
    mkEdge('e77', 'n7', 'n7'),
    mkEdge('e56', 'n5', 'n6'),
    mkEdge('e65', 'n6', 'n5'),
    mkEdge('eGhost', 'n1', 'nGhost'),
    mkEdge('eNullSrc', null, 'n2'),
    mkEdge('eNullTgt', 'n1', null),
  ],
  designedOnlyEdges: [
    mkEdge('d15', 'n1', 'n5'),
    mkEdge('dGhost', 'n1', 'nGhost2'),
    mkEdge('dNull', null, 'n2'),
  ],
  ports: [{
    id: 'p1', name: 'port-a', apiId: null, crate: 'crate-core',
    requestType: 'Req', responseType: 'Res', direction: 'caller->callee',
    type: 'grpc', properties: {}, evidenceIds: [],
  }],
  sourceRoles: {},
} as unknown as ArchitectureModel);

const index = buildIndex(mkModel());

/* ── src/sim/engine.ts 侧的最小场景 (供 causal.ts 用) ── */

const simNodes = new Map<string, SimNode>([
  ['n1', { id: 'n1', name: 'alpha', kind: 'Service', domainId: 'Core', evidenceIds: [] }],
  ['n2', { id: 'n2', name: 'beta', kind: 'Service', domainId: 'Data', evidenceIds: [] }],
  ['n3', { id: 'n3', name: 'gamma', kind: 'Service', domainId: 'Core', evidenceIds: [] }],
]);

const simEdges = new Map<string, SimEdge>([
  ['e1', { id: 'e1', sourceId: 'n1', targetId: 'n2', type: 'grpc-call', directed: true, guardId: null, verification: 'Implemented' }],
  ['e2', { id: 'e2', sourceId: 'n2', targetId: 'n3', type: 'grpc-call', directed: true, guardId: null, verification: 'Implemented' }],
]);

const scenarioGraph: ScenarioGraph = { nodes: simNodes, edges: simEdges, baseRevision: 'test-rev' };

const simSteps = [
  { seq: 1, actor: 'n1', action: 'call', target: 'n2' },
  { seq: 2, actor: 'n2', action: 'call', target: 'n3' },
];

const simBase = {
  caseId: 'CASE-G', caseTitle: 'graph', steps: simSteps, rules: [] as CausalRule[],
  interventions: [] as Intervention[], graph: scenarioGraph, seed: 42, modelRevision: 'test-rev',
};

/* ── buildIndex ─────────────────────────────────────────────────── */

describe('buildIndex (索引构建与边的丢弃规则)', () => {
  it('节点 / 端口 / 容器按 id 入索引', () => {
    expect(index.nodes.size).toBe(7);
    expect(index.ports.size).toBe(1);
    expect(index.containers.size).toBe(5);
    expect(index.model.counts).toEqual({});
  });

  it('指向不存在节点的边被丢弃 (两端都必须存在)', () => {
    expect(index.edges.has('eGhost')).toBe(false);
    expect(index.graph.hasEdge('n1', 'nGhost')).toBe(false);
    expect(index.edges.size).toBe(6);
  });

  it('sourceId / targetId 为空的边被丢弃', () => {
    expect(index.edges.has('eNullSrc')).toBe(false);
    expect(index.edges.has('eNullTgt')).toBe(false);
    expect(index.graph.size).toBe(7);
  });

  it('designedOnlyEdges 单独索引, 但同样进图 (渲染时换样式而已)', () => {
    expect(index.designedEdges.has('d15')).toBe(true);
    expect(index.edges.has('d15')).toBe(false);
    expect(index.graph.hasEdge('n1', 'n5')).toBe(true);
  });

  it('designedOnlyEdges 同样要过存在性检查', () => {
    expect(index.designedEdges.has('dGhost')).toBe(false);
    expect(index.designedEdges.has('dNull')).toBe(false);
    expect(index.designedEdges.size).toBe(1);
  });
});

/* ── 基础查询 ───────────────────────────────────────────────────── */

describe('基础查询 (getNode / getEdge / neighbors / inEdges / outEdges)', () => {
  it('getNode: 命中返回节点, 未命中返回 undefined', () => {
    expect(getNode(index, 'n1')?.name).toBe('alpha');
    expect(getNode(index, 'nope')).toBeUndefined();
  });

  it('getEdge: 普通边与 designedOnly 边都能查到, 未命中返回 undefined', () => {
    expect(getEdge(index, 'e12')?.sourceId).toBe('n1');
    expect(getEdge(index, 'd15')?.targetId).toBe('n5');
    expect(getEdge(index, 'nope')).toBeUndefined();
  });

  it('neighbors: 出边与入边取并集', () => {
    expect([...neighbors(index, 'n1')].sort()).toEqual(['n2', 'n4', 'n5']);
    expect([...neighbors(index, 'n2')].sort()).toEqual(['n1', 'n3']);
  });

  it('neighbors: 节点不存在时返回空数组', () => {
    expect(neighbors(index, 'nope')).toEqual([]);
  });

  it('inEdges: 取入边并还原成 GraphEdge', () => {
    expect(inEdges(index, 'n2').map((e) => e.id)).toEqual(['e12']);
    expect(inEdges(index, 'n1')).toEqual([]);
  });

  it('inEdges / outEdges: 节点不存在时返回空数组', () => {
    expect(inEdges(index, 'nope')).toEqual([]);
    expect(outEdges(index, 'nope')).toEqual([]);
  });

  it('outEdges: 出边含 designedOnly 边', () => {
    expect(outEdges(index, 'n1').map((e) => e.id).sort()).toEqual(['d15', 'e12', 'e14']);
  });
});

/* ── 上下游闭包 ─────────────────────────────────────────────────── */

describe('上下游闭包 (ancestors / descendants)', () => {
  it('ancestors: 沿入边向上可达 (不含自身)', () => {
    expect([...ancestors(index, 'n3')].sort()).toEqual(['n1', 'n2']);
    expect(ancestors(index, 'n1').size).toBe(0);
  });

  it('ancestors: 节点不存在时返回空集合', () => {
    expect(ancestors(index, 'nope').size).toBe(0);
  });

  it('descendants: 沿出边向下可达 (不含自身)', () => {
    expect([...descendants(index, 'n1')].sort()).toEqual(['n2', 'n3', 'n4', 'n5', 'n6']);
  });

  it('descendants: 自环节点不把自身算进下游', () => {
    expect(descendants(index, 'n7').size).toBe(0);
    expect(ancestors(index, 'n7').size).toBe(0);
  });

  it('descendants: 节点不存在时返回空集合', () => {
    expect(descendants(index, 'nope').size).toBe(0);
  });
});

/* ── 诱导子图 ───────────────────────────────────────────────────── */

describe('诱导子图 (subgraph)', () => {
  it('只保留两端都在集合内的边 (诱导子图语义)', () => {
    const r = subgraph(index, ['n1', 'n2', 'n3']);
    expect(r.nodeIds).toEqual(['n1', 'n2', 'n3']);
    expect(r.edgeIds).toEqual(['e12', 'e23']);
  });

  it('designedOnlyEdges 也参与子图边计算', () => {
    const r = subgraph(index, ['n1', 'n5']);
    expect(r.nodeIds).toEqual(['n1', 'n5']);
    expect(r.edgeIds).toEqual(['d15']);
  });

  it('集合中不存在的节点 id 被过滤掉', () => {
    const r = subgraph(index, ['n1', 'n2', 'nGhost']);
    expect(r.nodeIds).toEqual(['n1', 'n2']);
    expect(r.edgeIds).toEqual(['e12']);
  });
});

/* ── 路径查询 ───────────────────────────────────────────────────── */

describe('路径查询 (findPath / dependencyPaths)', () => {
  it('findPath: 返回最短有向路径', () => {
    expect(findPath(index, 'n1', 'n3')).toEqual(['n1', 'n2', 'n3']);
  });

  it('findPath: source === target 时返回 [source]', () => {
    expect(findPath(index, 'n1', 'n1')).toEqual(['n1']);
  });

  it('findPath: 端点不存在时返回 null', () => {
    expect(findPath(index, 'n1', 'nGhost')).toBeNull();
    expect(findPath(index, 'nGhost', 'n1')).toBeNull();
  });

  it('findPath: 不可达时返回 null', () => {
    expect(findPath(index, 'n5', 'n4')).toBeNull();
  });

  it('dependencyPaths: 枚举所有简单路径', () => {
    const paths = dependencyPaths(index, 'n1');
    expect(paths.length).toBe(5);
    expect(paths).toContainEqual(['n1', 'n2']);
    expect(paths).toContainEqual(['n1', 'n2', 'n3']);
    expect(paths).toContainEqual(['n1', 'n4']);
    expect(paths).toContainEqual(['n1', 'n5']);
    expect(paths).toContainEqual(['n1', 'n5', 'n6']);
  });

  it('dependencyPaths: limit 截断生效', () => {
    expect(dependencyPaths(index, 'n1', 0)).toEqual([]);
    expect(dependencyPaths(index, 'n1', 2).length).toBeLessThan(dependencyPaths(index, 'n1').length);
  });

  it('dependencyPaths: 根节点不存在时返回空数组', () => {
    expect(dependencyPaths(index, 'nope')).toEqual([]);
  });
});

/* ── 环与影响范围 ───────────────────────────────────────────────── */

describe('环与影响范围 (findCycles / findImpactSubgraph)', () => {
  it('findCycles: 检出环与自环', () => {
    const cycles = findCycles(index);
    expect(cycles.some((c) => c.includes('n5') && c.includes('n6'))).toBe(true);
    expect(cycles.some((c) => c[0] === 'n7' && c.length === 2)).toBe(true);
    expect(cycles.length).toBe(2);
  });

  it('findCycles: limit 截断生效', () => {
    expect(findCycles(index, 0)).toEqual([]);
    expect(findCycles(index, 1).length).toBe(1);
  });

  it('findImpactSubgraph: 下游闭包 + 用到的边', () => {
    const r = findImpactSubgraph(index, 'n1');
    expect([...r.nodeIds].sort()).toEqual(['n1', 'n2', 'n3', 'n4', 'n5', 'n6']);
    expect([...r.edgeIds].sort()).toEqual(['d15', 'e12', 'e14', 'e23', 'e56', 'e65']);
  });

  it('findImpactSubgraph: 自环节点只影响自己', () => {
    const r = findImpactSubgraph(index, 'n7');
    expect(r.nodeIds).toEqual(['n7']);
    expect(r.edgeIds).toEqual(['e77']);
  });

  it('findImpactSubgraph: 节点不存在时返回空', () => {
    const r = findImpactSubgraph(index, 'nope');
    expect(r.nodeIds).toEqual([]);
    expect(r.edgeIds).toEqual([]);
  });
});

/* ── 容器层级 ───────────────────────────────────────────────────── */

describe('容器层级 (containerChildren / containerPath / roomNodes)', () => {
  it('containerChildren: 返回直接子容器', () => {
    expect(containerChildren(index, 'cFloor').map((c) => c.id)).toEqual(['cRoomA', 'cRoomB', 'cRoomC']);
  });

  it('containerChildren: 不存在的子容器被过滤, 不存在的容器返回空数组', () => {
    expect(containerChildren(index, 'cRoomC')).toEqual([]);
    expect(containerChildren(index, 'nope')).toEqual([]);
  });

  it('containerPath: 从根到当前节点的完整链路', () => {
    expect(containerPath(index, 'cRoomA').map((c) => c.id)).toEqual(['cSys', 'cFloor', 'cRoomA']);
    expect(containerPath(index, 'cSys').map((c) => c.id)).toEqual(['cSys']);
  });

  it('containerPath: 容器不存在时返回空数组', () => {
    expect(containerPath(index, 'nope')).toEqual([]);
  });

  it('roomNodes: 按 properties.crate 匹配', () => {
    expect(roomNodes(index, 'cRoomA').map((n) => n.id)).toEqual(['n1', 'n2', 'n5', 'n6']);
    expect(roomNodes(index, 'cRoomC').map((n) => n.id)).toEqual(['n3', 'n4']);
  });

  it('roomNodes: room 没有 crate 属性时回退到 room.name', () => {
    expect(roomNodes(index, 'cRoomB').map((n) => n.id)).toEqual(['n3', 'n4']);
  });

  it('roomNodes: room 不存在时返回空数组', () => {
    expect(roomNodes(index, 'nope')).toEqual([]);
  });
});

/* ── causal.ts: A/B 因果解释 ────────────────────────────────────── */

describe('A/B 因果分支 (causal.ts)', () => {
  it('单侧新增节点属于结构差分, 结论仍是 NO_DIFFERENCE', () => {
    const add: Intervention = {
      interventionId: 'INT-ADD', kind: 'AddInteractiveElement', targetId: 'n1',
      label: 'insert', origin: 'HypotheticalExperiment', payload: { kind: 'Processor', name: 'X' },
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [add], index);
    expect(r.explanation.firstDivergence).toBeNull();
    expect(r.explanation.terminalDiff).toEqual({});
    expect(r.explanation.structuralOnlyNodeIds).toContain('X-INT-ADD');
    expect(r.explanation.conclusion).toBe('NO_DIFFERENCE');
  });

  it('有差异但一条规则都没执行 → UNKNOWN (不宣称因果)', () => {
    const fault: Intervention = {
      interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
      label: 'fault', origin: 'HypotheticalExperiment',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [fault], index);
    expect(r.explanation.firstDivergence).not.toBeNull();
    expect(r.explanation.terminalDiff.n1).toBeDefined();
    expect(r.explanation.conclusion).toBe('UNKNOWN');
  });

  it('只有基线执行了规则 → DIFFERENT (不能因 B 侧无规则就降级成 UNKNOWN)', () => {
    const natural: CausalRule = {
      ruleId: 'R-NAT', name: '自然规则', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'noop',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const disable: Intervention = {
      interventionId: 'INT-DIS', kind: 'DisableNode', targetId: 'n1',
      label: 'disable', origin: 'HypotheticalExperiment',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [natural],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [disable], index);
    expect(r.baseline.executedRuleIds).toContain('R-NAT');
    expect(r.branch.executedRuleIds).toEqual([]);
    expect(r.explanation.conclusion).toBe('DIFFERENT');
  });

  it('B 分支被安全限额截断 → 假设里必须写明截断', () => {
    const retryRule: CausalRule = {
      ruleId: 'R-RETRY', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'error.code ∈ {Unavailable, Timeout}', then: 'retry',
      retry: { max: 3, backoffMs: 100 }, evidenceIds: [], origin: 'ObservedReplay',
    };
    const fault: Intervention = {
      interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
      label: 'fault', origin: 'HypotheticalExperiment',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [retryRule],
      graph: scenarioGraph, seed: 42, modelRevision: 'r', limits: { maxEvents: 8 },
    }, [fault], index);
    expect(r.baseline.truncated).toBe(false);
    expect(r.branch.truncated).toBe(true);
    expect(r.explanation.assumptions.some((a) => a.includes('截断'))).toBe(true);
  });

  it('分歧点给出状态迁移描述 (不能只报事件 ID)', () => {
    const fault: Intervention = {
      interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
      label: 'fault', origin: 'HypotheticalExperiment',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [fault], index);
    expect(r.explanation.firstDivergenceDetail).not.toBeNull();
    expect(r.explanation.firstDivergenceDetail?.a).toContain('→');
    expect(r.explanation.firstDivergenceDetail?.b).toContain('→');
    expect(r.explanation.affectedNodeIds).toContain('n1');
    expect(r.explanation.propagationPath.length).toBeGreaterThan(0);
  });

  it('Recovered 事件被记为恢复', () => {
    const okRule: CausalRule = {
      ruleId: 'R-OK', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'retry',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [okRule],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [], index);
    expect(r.explanation.recovery).toContain('Recovered');
    expect(r.explanation.compensation).toBeNull();
  });

  it('Saga 补偿链被执行时记为补偿', () => {
    const sagaRule: CausalRule = {
      ruleId: 'R-SAGA-COMPENSATE', name: 'Saga compensation chain', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'compensate',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g',
      steps: [...simSteps, { seq: 3, actor: 'n2', action: 'compensate', target: 'n3' }],
      rules: [sagaRule], graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [], index);
    expect(r.explanation.compensation).toContain('R-SAGA-COMPENSATE');
  });

  it('canonicalEquality: 轨迹长度不同 → 报告首个差异位置', () => {
    const a = runSimulation(simBase);
    const b = runSimulation({ ...simBase, limits: { maxEvents: 3 } });
    const eq = canonicalEquality(a, b);
    expect(eq.same).toBe(false);
    expect(eq.diffAt).toBe(3);
  });

  it('canonicalEquality: 反向比较同样能定位差异', () => {
    const a = runSimulation({ ...simBase, limits: { maxEvents: 3 } });
    const b = runSimulation(simBase);
    const eq = canonicalEquality(a, b);
    expect(eq.same).toBe(false);
    expect(eq.diffAt).toBe(3);
  });
});

/* ── engine.ts: 扩展分支 (全局覆盖率门禁需要) ─────────────────────── */

describe('引擎扩展分支 (engine.ts)', () => {
  it('护栏合取: 两项都命中', () => {
    expect(evaluateGuard('state == Running && consecutive_failures >= 0', {
      state: 'Running', numeric: { consecutive_failures: 0 },
    })).toEqual({ ok: true, known: true });
  });

  it('护栏合取: 其中一项不命中 → 立即失败', () => {
    expect(evaluateGuard('state == Completed && consecutive_failures >= 0', {
      state: 'Running', numeric: { consecutive_failures: 0 },
    })).toEqual({ ok: false, known: true });
  });

  it('护栏合取: 其中一项不可判定 → known=false (不猜)', () => {
    expect(evaluateGuard('state == Running && mystery_expr == 1', {
      state: 'Running', numeric: {},
    })).toEqual({ ok: false, known: false });
  });

  it('护栏: breaker_state 比较', () => {
    expect(evaluateGuard('breaker_state == Open', { state: 'Idle', breakerState: 'Open' }))
      .toEqual({ ok: true, known: true });
    expect(evaluateGuard('breaker_state == Open', { state: 'Idle' } as never))
      .toEqual({ ok: false, known: false });
  });

  it('护栏: 无法识别的表达式 → UNKNOWN', () => {
    expect(evaluateGuard('this is not a guard', { state: 'Idle', numeric: {} }))
      .toEqual({ ok: false, known: false });
  });

  it('护栏: 数值比较的四种运算符', () => {
    expect(evaluateGuard('a > b', { state: 'Idle', numeric: { a: 2, b: 1 } }).ok).toBe(true);
    expect(evaluateGuard('a < b', { state: 'Idle', numeric: { a: 1, b: 2 } }).ok).toBe(true);
    expect(evaluateGuard('a <= b', { state: 'Idle', numeric: { a: 1, b: 1 } }).ok).toBe(true);
    expect(evaluateGuard('a == b', { state: 'Idle', numeric: { a: 3, b: 3 } }).ok).toBe(true);
  });

  it('护栏: 数值上下文缺失 → UNKNOWN', () => {
    expect(evaluateGuard('a > b', { state: 'Idle' } as never)).toEqual({ ok: false, known: false });
  });

  it('干预: 各类干预都编译进图增量', () => {
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-DE', kind: 'DisableEdge', targetId: 'e2', label: 'x', origin: 'DesignedSimulation' },
      { interventionId: 'INT-CG', kind: 'ChangeGuard', targetId: 'n1', label: 'x', value: 'R-RETRY', payload: { guard: 'state == Failed' }, origin: 'DesignedSimulation' },
      { interventionId: 'INT-CT', kind: 'ChangeTimeout', targetId: 'n1', label: 'x', value: 'R-RETRY', payload: { timeoutMs: 1234 }, origin: 'DesignedSimulation' },
      { interventionId: 'INT-CR', kind: 'ChangeRetry', targetId: 'n1', label: 'x', value: 'R-RETRY', payload: { max: 7 }, origin: 'DesignedSimulation' },
      { interventionId: 'INT-DM', kind: 'DelayMessage', targetId: 'n1', label: 'x', payload: { delayMs: 500 }, origin: 'DesignedSimulation' },
      { interventionId: 'INT-RW', kind: 'RewireGraph', targetId: 'n1', label: 'x', payload: { from: 'n1', to: 'n3', edgeId: 'e2' }, origin: 'DesignedSimulation' },
    ]);
    expect(delta.disabledEdges).toEqual(['e2']);
    expect(delta.guardOverrides.get('R-RETRY')).toBe('state == Failed');
    expect(delta.timingOverrides.get('R-RETRY')?.timeoutMs).toBe(1234);
    expect(delta.timingOverrides.get('R-RETRY')?.retryMax).toBe(7);
    expect(delta.timingOverrides.get('n1')?.delayMs).toBe(500);
    expect(delta.removedEdges).toContain('e2');
    expect(delta.rewired).toEqual([{ from: 'n1', to: 'n3', replacedEdgeId: 'e2', newEdgeId: 'W-INT-RW' }]);
  });

  it('干预: 缺省 payload / 未知种类被安全忽略', () => {
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-CG2', kind: 'ChangeGuard', targetId: 'n1', label: 'x', value: 'R-X', origin: 'DesignedSimulation' },
      { interventionId: 'INT-CT2', kind: 'ChangeTimeout', targetId: 'n1', label: 'x', origin: 'DesignedSimulation' },
      { interventionId: 'INT-CR2', kind: 'ChangeRetry', targetId: 'n1', label: 'x', origin: 'DesignedSimulation' },
      { interventionId: 'INT-Z', kind: 'NotAKind' as never, targetId: 'n1', label: 'x', origin: 'DesignedSimulation' },
    ]);
    expect(delta.guardOverrides.size).toBe(0);
    expect(delta.timingOverrides.size).toBe(0);
    expect(delta.addedNodes.length).toBe(0);
    expect(delta.disabledNodes.length).toBe(0);
  });

  it('干预: 插入元素缺省 kind / name', () => {
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-X', kind: 'AddInteractiveElement', targetId: 'n1', label: 'x', origin: 'HypotheticalExperiment' },
    ]);
    expect(delta.addedNodes[0].id).toBe('X-INT-X');
    expect(delta.addedNodes[0].kind).toBe('Processor');
    expect(delta.addedNodes[0].name).toBe('插入元素-INT-X');
    expect(delta.rewired[0]).toEqual({ from: 'n1', to: 'n2', replacedEdgeId: 'e1', newEdgeId: 'X-INT-X' });
  });

  it('干预: 插入元素可指定要改写的源边', () => {
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-Y', kind: 'AddInteractiveElement', targetId: 'n1', label: 'x', origin: 'HypotheticalExperiment', payload: { fromEdgeId: 'e2' } },
    ]);
    expect(delta.rewired[0].replacedEdgeId).toBe('e2');
    expect(delta.rewired[0].from).toBe('n2');
    expect(delta.rewired[0].to).toBe('n3');
  });

  it('干预: 找不到可改写的源边 → 不插入元素, 且上报诊断', () => {
    const bad: Intervention = {
      interventionId: 'INT-Z', kind: 'AddInteractiveElement', targetId: 'ghost',
      label: 'x', origin: 'HypotheticalExperiment',
    };
    const delta = applyInterventions(scenarioGraph, [bad]);
    expect(delta.addedNodes.length).toBe(0);
    const r = runSimulation({ ...simBase, interventions: [bad] });
    expect(r.diagnostics.some((d) => d.includes('未找到可改写的源边'))).toBe(true);
  });

  it('干预: RewireGraph 真正改写边 (指向不存在节点的改写被跳过)', () => {
    const ok = runSimulation({
      ...simBase,
      interventions: [{
        interventionId: 'INT-RW', kind: 'RewireGraph', targetId: 'n1', label: 'x',
        origin: 'HypotheticalExperiment', payload: { from: 'n1', to: 'n3', edgeId: 'e2' },
      }],
    });
    expect(ok.outcome).toBe('SUCCESS');
    const skipped = runSimulation({
      ...simBase,
      interventions: [{
        interventionId: 'INT-RW2', kind: 'RewireGraph', targetId: 'n1', label: 'x',
        origin: 'HypotheticalExperiment', payload: { from: 'n1', to: 'ghost' },
      }],
    });
    expect(skipped.outcome).toBe('SUCCESS');
  });

  it('规则带 timeoutMs → 护栏拿到 open_duration / max_interval', () => {
    const rule: CausalRule = {
      ruleId: 'R-TIMEOUT', name: '超时保护', scopeNodeIds: ['n1'],
      when: 'elapsed >= open_duration', then: 'timeout', timeoutMs: 0,
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.executedRuleIds).toContain('R-TIMEOUT');
    expect(r.diagnostics.some((d) => d.includes('护栏无法判定'))).toBe(false);
  });

  it('规则护栏不可判定 → 记诊断并跳过该规则', () => {
    const rule: CausalRule = {
      ruleId: 'R-UNK', name: '未知护栏', scopeNodeIds: ['n1'],
      when: 'this is not a guard', then: 'noop',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.diagnostics.some((d) => d.includes('护栏无法判定'))).toBe(true);
    expect(r.executedRuleIds).toEqual([]);
  });

  it('安全限额: maxMillis 超时 → 截断并标记 TIMEOUT', () => {
    const r = runSimulation({ ...simBase, limits: { maxMillis: -1 } });
    expect(r.truncated).toBe(true);
    expect(r.outcome).toBe('TIMEOUT');
    expect(r.diagnostics.some((d) => d.includes('maxMillis'))).toBe(true);
  });

  it('安全限额: maxSteps 截断 → 标记实际执行步数', () => {
    const r = runSimulation({ ...simBase, limits: { maxSteps: 1 } });
    expect(r.truncated).toBe(true);
    expect(r.diagnostics.some((d) => d.includes('maxSteps'))).toBe(true);
  });

  it('步骤 actor 不存在 → 记一条空事件并继续', () => {
    const r = runSimulation({ ...simBase, steps: [{ seq: 1, actor: 'ghost', action: 'call', target: 'n2' }] });
    expect(r.events.length).toBe(1);
    expect(r.events[0].sourceNodeId).toBeNull();
    expect(r.events[0].nextState).toBeNull();
  });

  it('规则命中但无 retry 配置 → 节点走 Recovered', () => {
    const rule: CausalRule = {
      ruleId: 'R-OK', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'retry',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.executedRuleIds).toContain('R-OK');
    expect(r.finalStates.n1).toBe('Recovered');
    expect(r.events.some((e) => e.nextState === 'Recovered')).toBe(true);
  });

  it('熔断规则 → Open → HalfOpen → Recovered 真走一遍状态机', () => {
    const rule: CausalRule = {
      ruleId: 'R-CB', name: 'Circuit Breaker Open', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'open', timeoutMs: 30000,
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.executedRuleIds).toContain('R-CB');
    expect(r.outcome).toBe('FAILURE');
    expect(r.diagnostics.some((d) => d.includes('熔断'))).toBe(true);
    expect(r.finalStates.n1).toBe('Recovered');
    expect(r.events.filter((e) => e.ruleId === 'R-CB').length).toBeGreaterThan(1);
  });

  it('Saga 规则 + compensate 步骤 → 真的执行补偿链', () => {
    const rule: CausalRule = {
      ruleId: 'R-SAGA-COMPENSATE', name: 'Saga compensation chain', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'compensate',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({
      ...simBase,
      rules: [rule],
      steps: [...simSteps, { seq: 3, actor: 'n2', action: 'compensate', target: 'n3' }],
    });
    expect(r.outcome).toBe('COMPENSATED');
    expect(r.diagnostics.some((d) => d.includes('执行真实补偿链'))).toBe(true);
    expect(r.events.some((e) => e.ruleId === 'R-SAGA-COMPENSATE')).toBe(true);
  });

  it('Saga 规则但没有 compensate 步骤 → 补偿未发生, 结论 Unknown', () => {
    const rule: CausalRule = {
      ruleId: 'R-SAGA-COMPENSATE', name: 'Saga compensation chain', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'compensate',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.outcome).toBe('FAILURE');
    expect(r.diagnostics.some((d) => d.includes('补偿未发生'))).toBe(true);
  });
});

/* ── 引擎扩展分支 2 (目标缺省 / 覆盖缺省值 / 规范轨迹) ───────────────── */

describe('引擎扩展分支 2 (engine.ts)', () => {
  /** 步骤没有 target → 所有 target ?? null 兜底路径 */
  const noTargetSteps = [{ seq: 1, actor: 'n1', action: 'ping' }];

  it('护栏: error.code 等值比较', () => {
    expect(evaluateGuard('error.code == Unavailable', {
      state: 'Idle', errorCode: 'Unavailable', numeric: {},
    })).toEqual({ ok: true, known: true });
    expect(evaluateGuard('error.code == Unavailable', {
      state: 'Idle', errorCode: 'Internal', numeric: {},
    })).toEqual({ ok: false, known: true });
  });

  it('步骤没有 target → 事件的 target 记 null', () => {
    const r = runSimulation({ ...simBase, steps: noTargetSteps });
    expect(r.events[0].targetNodeId).toBeNull();
    expect(r.events.some((e) => e.nextState === 'Completed')).toBe(true);
  });

  it('禁用节点 + 无 target 步骤 → 阻断事件 target 也是 null', () => {
    const r = runSimulation({
      ...simBase, steps: noTargetSteps,
      interventions: [{
        interventionId: 'INT-DIS', kind: 'DisableNode', targetId: 'n1',
        label: 'x', origin: 'HypotheticalExperiment',
      }],
    });
    expect(r.outcome).toBe('BLOCKED');
    expect(r.events.some((e) => e.nextState === 'Failed' && e.targetNodeId === null)).toBe(true);
  });

  it('注入故障 + 无 target 步骤 → 失败事件 target 也是 null', () => {
    const r = runSimulation({
      ...simBase, steps: noTargetSteps,
      interventions: [{
        interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
        label: 'x', origin: 'HypotheticalExperiment',
      }],
    });
    expect(r.outcome).toBe('FAILURE');
    expect(r.events.some((e) => e.nextState === 'Failed' && e.targetNodeId === null)).toBe(true);
  });

  it('退避规则缺 backoffMs → 用 100ms 兜底', () => {
    const rule: CausalRule = {
      ruleId: 'R-BO', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'error.code ∈ {Unavailable, Timeout}', then: 'retry',
      retry: { max: 2 } as never,
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({
      ...simBase, steps: noTargetSteps, rules: [rule],
      interventions: [{
        interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
        label: 'x', origin: 'HypotheticalExperiment',
      }],
    });
    expect(r.events.some((e) => e.nextState === 'Waiting')).toBe(true);
    expect(r.diagnostics.some((d) => d.includes('退避'))).toBe(true);
    expect(r.finalStates.n1).toBe('Failed');
  });

  it('熔断规则 + ChangeTimeout 覆盖 → 用覆盖后的超时值', () => {
    const rule: CausalRule = {
      ruleId: 'R-CB', name: 'Circuit Breaker Open', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'open', timeoutMs: 30000,
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({
      ...simBase, steps: noTargetSteps, rules: [rule],
      interventions: [{
        interventionId: 'INT-CT', kind: 'ChangeTimeout', targetId: 'n1', label: 'x',
        value: 'R-CB', payload: { timeoutMs: 1234 }, origin: 'DesignedSimulation',
      }],
    });
    expect(r.diagnostics.some((d) => d.includes('1234ms'))).toBe(true);
  });

  it('补偿步骤没有 target → 补偿事件 target 也是 null', () => {
    const rule: CausalRule = {
      ruleId: 'R-SAGA-COMPENSATE', name: 'Saga compensation chain', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'compensate',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({
      ...simBase, rules: [rule],
      steps: [...simSteps, { seq: 3, actor: 'n2', action: 'compensate' }],
    });
    expect(r.outcome).toBe('COMPENSATED');
    expect(r.events.some((e) => e.ruleId === 'R-SAGA-COMPENSATE' && e.targetNodeId === null)).toBe(true);
  });

  it('干预缺省值: ChangeGuard 无 value / ChangeRetry 无 payload / DelayMessage 无 payload', () => {
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-CG3', kind: 'ChangeGuard', targetId: 'n1', label: 'x', origin: 'DesignedSimulation' },
      { interventionId: 'INT-CR3', kind: 'ChangeRetry', targetId: 'n1', label: 'x', value: 'R-Y', origin: 'DesignedSimulation' },
      { interventionId: 'INT-DM3', kind: 'DelayMessage', targetId: 'n2', label: 'x', origin: 'DesignedSimulation' },
      { interventionId: 'INT-RW3', kind: 'RewireGraph', targetId: 'n1', label: 'x', payload: {}, origin: 'DesignedSimulation' },
    ]);
    expect(delta.guardOverrides.size).toBe(0);
    expect(delta.timingOverrides.get('R-Y')?.retryMax).toBe(0);
    expect(delta.timingOverrides.get('n2')?.delayMs).toBe(0);
    expect(delta.rewired.length).toBe(0);
    expect(delta.removedEdges.length).toBe(0);
  });

  it('干预缺省值: RewireGraph 连 payload 字段都没有 → 不得抛错, 什么都不改', () => {
    // `it.payload ?? {}` の **フォールバック側** (payload 未指定) の経路。
    // payload が null ではなく undefined の場合に空オブジェクトへ落ちることを保証する。
    const delta = applyInterventions(scenarioGraph, [
      { interventionId: 'INT-RW4', kind: 'RewireGraph', targetId: 'n1', label: 'x', origin: 'DesignedSimulation' } as unknown as Intervention,
    ]);
    expect(delta.rewired.length).toBe(0);
    expect(delta.removedEdges.length).toBe(0);
  });

  it('DisableEdge 干预 → 运行图里真的去掉这条边 (运行本身不受影响)', () => {
    const r = runSimulation({
      ...simBase,
      interventions: [{
        interventionId: 'INT-DE', kind: 'DisableEdge', targetId: 'e2',
        label: 'x', origin: 'DesignedSimulation',
      }],
    });
    expect(r.outcome).toBe('SUCCESS');
    expect(r.events.length).toBe(6);
  });

  it('canonicalTrace: 事件字段为空时用 - 占位', () => {
    const r = runSimulation({ ...simBase, steps: [{ seq: 1, actor: 'ghost', action: 'ping' }] });
    expect(canonicalTrace(r)).toBe('1:1:-->-:-~-:-');
  });

  it('ChangeRetry 覆盖真的改写退避次数 (不是只改一张表)', () => {
    const rule: CausalRule = {
      ruleId: 'R-RT', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'error.code ∈ {Unavailable, Timeout}', then: 'retry',
      retry: { max: 3, backoffMs: 100 }, evidenceIds: [], origin: 'ObservedReplay',
    };
    const fault: Intervention = {
      interventionId: 'INT-F', kind: 'InjectFault', targetId: 'n1',
      label: 'x', origin: 'HypotheticalExperiment',
    };
    const base = runSimulation({ ...simBase, rules: [rule], interventions: [fault] });
    const overridden = runSimulation({
      ...simBase, rules: [rule],
      interventions: [
        fault,
        {
          interventionId: 'INT-CR', kind: 'ChangeRetry', targetId: 'n1', label: 'x',
          value: 'R-RT', payload: { max: 1 }, origin: 'DesignedSimulation',
        },
      ],
    });
    expect(base.events.filter((e) => e.nextState === 'Waiting').length).toBe(3);
    expect(overridden.events.filter((e) => e.nextState === 'Waiting').length).toBe(1);
  });

  it('熔断规则没有 timeoutMs → 用 30000ms 兜底', () => {
    const rule: CausalRule = {
      ruleId: 'R-CB', name: 'Circuit Breaker Open', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'open',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.diagnostics.some((d) => d.includes('30000ms'))).toBe(true);
  });

  it('规则同时带 timeoutMs 与 retry → 护栏拿到两套常量', () => {
    const rule: CausalRule = {
      ruleId: 'R-BOTH', name: 'Timeout guard', scopeNodeIds: ['n1'],
      when: 'max_retries >= 1', then: 'timeout', timeoutMs: 5000,
      retry: { max: 2, backoffMs: 80 }, evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, rules: [rule] });
    expect(r.executedRuleIds).toContain('R-BOTH');
  });

  it('命中规则且没有 target → Recovered 事件的 target 也是 null', () => {
    const rule: CausalRule = {
      ruleId: 'R-OK', name: 'Retry backoff', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'retry',
      evidenceIds: [], origin: 'ObservedReplay',
    };
    const r = runSimulation({ ...simBase, steps: noTargetSteps, rules: [rule] });
    expect(r.events.some((e) => e.nextState === 'Recovered' && e.targetNodeId === null)).toBe(true);
  });
});

/* ── causal.ts 补充 (分歧点状态迁移的缺省占位) ─────────────────────── */

describe('A/B 因果分支 2 (causal.ts)', () => {
  it('干预让步骤 actor 从不存在变成存在 → 分歧点的状态迁移用 — 占位', () => {
    const add: Intervention = {
      interventionId: 'INT-ADD', kind: 'AddInteractiveElement', targetId: 'n1',
      label: 'insert', origin: 'HypotheticalExperiment', payload: { kind: 'Processor', name: 'X' },
    };
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g',
      steps: [{ seq: 1, actor: 'X-INT-ADD', action: 'call', target: 'n2' }],
      rules: [], graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [add], index);
    expect(r.explanation.firstDivergence).not.toBeNull();
    expect(r.explanation.firstDivergenceDetail?.a).toBe('— → —');
    expect(r.explanation.firstDivergenceDetail?.b).toBe('Idle → Running');
  });

  it('规则没有 evidenceIds → 证据列表为空而不是崩', () => {
    const ruleNoEvidence = {
      ruleId: 'R-NOE', name: '自然规则', scopeNodeIds: ['n1'],
      when: 'consecutive_failures >= 0', then: 'noop',
      origin: 'ObservedReplay',
    } as unknown as CausalRule;
    const r = runBranch({
      caseId: 'CASE-G', caseTitle: 'g', steps: simSteps, rules: [ruleNoEvidence],
      graph: scenarioGraph, seed: 42, modelRevision: 'r',
    }, [], index);
    expect(r.baseline.executedRuleIds).toContain('R-NOE');
    expect(r.explanation.evidenceIds).toEqual([]);
  });
});
