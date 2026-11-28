// [left edge, floor height, width] in trail-local coordinates. All sections
// connect the entry (429) to a garden floor (385) before the giant exit gate.
type Span = readonly [number, number, number];
export type Blueprint = { name: string; puzzle: 'math' | 'bells' | 'conduit' | 'wisps' | 'plates' | 'blooms' | 'arena'; road: readonly Span[] };
export const blueprints: readonly Blueprint[] = [
  { name: 'Splitstone Road', puzzle: 'math', road: [[0,429,252],[338,414,106],[525,367,102],[718,385,722]] },
  { name: 'Bellflower Crossing', puzzle: 'bells', road: [[0,429,282],[376,355,122],[589,398,74],[749,385,691]] },
  { name: 'The Lost Switchback', puzzle: 'plates', road: [[0,429,218],[294,391,118],[469,338,106],[661,385,779]] },
  { name: 'Adder’s Stair', puzzle: 'math', road: [[0,429,210],[279,403,90],[437,374,94],[596,344,73],[733,385,707]] },
  { name: 'Copper Circuit', puzzle: 'conduit', road: [[0,429,310],[419,408,195],[691,385,749]] },
  { name: 'Tumblepetal Bluff', puzzle: 'blooms', road: [[0,429,188],[263,452,144],[471,398,111],[678,385,762]] },
  { name: 'Wandering Lanterns', puzzle: 'wisps', road: [[0,429,271],[365,443,106],[564,363,134],[754,385,686]] },
  { name: 'Fraction Fork', puzzle: 'math', road: [[0,429,319],[402,343,146],[619,385,821]] },
  { name: 'Torn Ribbon Run', puzzle: 'bells', road: [[0,429,227],[337,390,139],[545,412,98],[747,385,693]] },
  { name: 'The Sealed Conservatory', puzzle: 'arena', road: [[0,429,276],[368,366,117],[576,411,77],[712,385,728]] },
  { name: 'Dewdrop Drop', puzzle: 'blooms', road: [[0,429,343],[451,460,113],[635,385,805]] },
  { name: 'Quotient Quarry', puzzle: 'math', road: [[0,429,197],[283,371,120],[490,430,174],[722,385,718]] },
  { name: 'The Bent Aqueduct', puzzle: 'conduit', road: [[0,429,192],[289,445,84],[469,376,102],[675,385,765]] },
  { name: 'Hush Hollow', puzzle: 'wisps', road: [[0,429,299],[382,360,160],[648,385,792]] },
  { name: 'Cracked Abacus', puzzle: 'math', road: [[0,429,178],[289,349,120],[518,421,104],[704,385,736]] },
  { name: 'Low Ledge Labyrinth', puzzle: 'plates', road: [[0,429,238],[310,466,82],[477,452,84],[655,385,785]] },
  { name: 'Peachlight Steps', puzzle: 'blooms', road: [[0,429,247],[315,406,90],[457,379,79],[587,352,83],[738,385,702]] },
  { name: 'Sumstone Ravine', puzzle: 'math', road: [[0,429,294],[394,370,101],[563,434,73],[715,385,725]] },
  { name: 'Kitewind Gallery', puzzle: 'bells', road: [[0,429,214],[306,367,154],[571,318,83],[724,385,716]] },
  { name: 'The Clockwork Cage', puzzle: 'arena', road: [[0,429,193],[287,414,92],[453,358,101],[659,385,781]] },
  { name: 'Firefly Flyover', puzzle: 'wisps', road: [[0,429,335],[427,338,163],[700,385,740]] },
  { name: 'Multiplication Mesa', puzzle: 'math', road: [[0,429,212],[272,458,75],[453,396,120],[679,385,761]] },
  { name: 'Amber Fault', puzzle: 'plates', road: [[0,429,255],[366,403,80],[513,431,115],[716,385,724]] },
  { name: 'Tangled Relay', puzzle: 'conduit', road: [[0,429,329],[407,392,127],[599,329,79],[747,385,693]] },
  { name: 'Moonpetal Gap', puzzle: 'blooms', road: [[0,429,165],[261,394,77],[407,365,142],[657,385,783]] },
  { name: 'The Broken Equation', puzzle: 'math', road: [[0,429,270],[339,457,91],[518,399,109],[721,385,719]] },
  { name: 'Chimebreaker Viaduct', puzzle: 'bells', road: [[0,429,186],[295,380,108],[479,331,93],[647,385,793]] },
  { name: 'Wispwind Cut', puzzle: 'wisps', road: [[0,429,293],[402,451,93],[607,360,63],[737,385,703]] },
  { name: 'Last Light Arithmetic', puzzle: 'math', road: [[0,429,225],[304,358,86],[474,399,86],[628,465,61],[758,385,682]] },
  { name: 'The Hollow Crown', puzzle: 'arena', road: [[0,429,304],[401,340,138],[647,385,793]] },
];

export function blueprintFor(stage: number, random: (salt: number) => (size: number) => number) {
  const index = (stage - 1) % blueprints.length;
  if (stage % 10 === 0) return blueprints[index];
  const block = Math.floor((stage - 1) / 10);
  const pick = random(9153 + block);
  const group = blueprints.slice(index - index % 10, index - index % 10 + 9);
  for (let i = group.length - 1; i > 0; i--) {
    const swap = pick(i + 1);
    [group[i], group[swap]] = [group[swap], group[i]];
  }
  return group[(stage - 1) % 10];
}

