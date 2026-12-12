import { facadeOrientation } from './plan-core.mjs';

export const amenityMassColors = { library: '#a5a292', museum: '#b59883' };
export const amenityFinishes = {
  paving: ['#c9bfae', 'detail'], coping: ['#e6dbc5', 'detail'], seat: ['#9b7253', 'amenityTrim'],
  structure: ['#5d6871', 'amenityTrim'], canopy: ['#477e92', 'amenityCanopy'], marker: ['#d2a451', 'amenityTrim'],
  planting: ['#648463', 'planting'], water: ['#388cad', 'poolWater'], lanes: ['#d8ece2', 'poolLane'],
  glass: ['#8dbfc7', 'glazing'], frame: ['#667c7e', 'amenityTrim'], rooflight: ['#9bc3ca', 'glazing'],
  bronze: ['#ad754d', 'amenityTrim'], entry: ['#53646d', 'glazing'],
  splashCourt: ['#cfc6b3', 'splashCourt'], splashWalk: ['#f4ead1', 'splashWalk'],
  splashPad: ['#66aebb', 'splashPad'], splashInlay: ['#bfdfdd', 'splashInlay'],
  splashGarden: ['#739565', 'splashGarden'], splashFlowers: ['#9785a9', 'splashFlowers'],
  splashRoof: ['#e9d2a1', 'splashRoof'], splashPosts: ['#73898a', 'amenityTrim'],
  splashNozzle: ['#4a7d88', 'poolWater'],
  plazaBrick: ['#b49382', 'plazaBrick'], plazaJoints: ['#dfd3be', 'plazaJoints'],
  cafeTable: ['#6a9a8e', 'cafeTable'], cafeChair: ['#d1a487', 'cafeChair'],
  fountainStone: ['#e4d4b2', 'fountainStone'], fountainJet: ['#87c6d6', 'poolWater'],
  plazaFlowers: ['#bd789b', 'plazaFlowers'],
};

const spanRing = ([left, right, near, far], point) => [[left, near], [right, near], [right, far], [left, far]].map(([u, v]) => point(u, v));

export function amenitySolid(kind, rings, y, height, base = () => 0, roof = () => height) {
  const [polygon, ...holes] = rings.map(ring => ring.map(({ x, z }) => ({ x, z, base: base(x, z), roof: roof(x, z) })));
  return { kind, x: polygon[0].x, z: polygon[0].z, y, polygon, holes, height: Math.max(...polygon.map(p => p.roof)), faceted: true };
}

const transitSizes = [[20, 7], [15, 5.6], [10, 4.4], [7, 3.5], [4.8, 2.6], [3, 1.8], [1.25, 1.25]];
const poolSizes = [[29, 17], [24, 14], [19, 11], [14, 8.2], [10, 6.4]];

export function amenityPlaza(pavedRings, places, joints, ground) {
  const solids = [], panels = [];
  const add = (kind, rings, y, height, base, roof) => solids.push(amenitySolid(kind, rings, y, height, base, roof));
  const pave = (kind, rings, surfaceLift) => {
    add(kind, rings, 0, surfaceLift, (x,z) => ground(x,z)-.08, (x,z) => ground(x,z)+surfaceLift);
    Object.assign(solids.at(-1), { groundFollowing:true, surfaceOnly:true, surfaceLift });
  };
  for (const rings of pavedRings) pave('plazaBrick', rings, .12);
  for (const rings of joints) pave('plazaJoints', rings, .145);
  const circle = (x,z,r,count=32) => Array.from({ length:count },(_,i) => {
    const angle = 2*Math.PI*i/count;
    return { x:x+r*Math.cos(angle),z:z+r*Math.sin(angle) };
  });
  const rect = (x,z,angle,w,d) => spanRing([-w/2,w/2,-d/2,d/2],(u,v) => ({
    x:x+u*Math.cos(angle)-v*Math.sin(angle),z:z+u*Math.sin(angle)+v*Math.cos(angle)
  }));
  for (const place of places) {
    const { x,z,kind,angle } = place;
    const y = ground(x,z)+.14;
    const disc = (finish, radius, lift, height, count) => add(finish,[circle(x,z,radius,count)],y+lift,height);
    if (kind === 'fountain') {
      const r = place.radius;
      disc('fountainStone',r,-.12,.24);
      add('fountainStone',[circle(x,z,r),circle(x,z,r-.42).reverse()],y+.12,.48);
      disc('water',r-.42,.35,.035);
      disc('fountainStone',r*.28,.35,.49,20);
      disc('fountainStone',r*.18,.84,.26,20);
      disc('fountainJet',.085,1.1,1.14,10);
      for (let i=0;i<8;i++) {
        const theta=i*Math.PI/4;
        const positions=[], indices=[];
        for (let j=0;j<=10;j++) {
          const t=j/10, run=r*(.07+t*.65), h=y+.38+(1-t)*.65+Math.sin(Math.PI*t)*r*.25;
          for (const w of [-.035,.035]) positions.push(x+Math.cos(theta)*run-Math.sin(theta)*w,h,z+Math.sin(theta)*run+Math.cos(theta)*w);
          if (j) indices.push(j*2-2,j*2-1,j*2,j*2-1,j*2+1,j*2);
        }
        panels.push({ kind:'fountainJet',positions,indices });
      }
    } else if (kind === 'table') {
      disc('structure',.09,0,.72,10);
      disc('cafeTable',.59,.72,.10,18);
      for (const theta of [angle,angle+Math.PI*.5,angle+Math.PI,angle+Math.PI*1.5]) {
        const cx=x+Math.cos(theta)*1.02, cz=z+Math.sin(theta)*1.02;
        const sy=ground(cx,cz)+.14;
        add('structure',[circle(cx,cz,.074,8)],sy,.46);
        add('cafeChair',[rect(cx,cz,theta,.49,.50)],sy+.44,.09);
        add('cafeChair',[rect(cx+Math.cos(theta)*.22,cz+Math.sin(theta)*.22,theta,.075,.51)],sy+.52,.40);
      }
    } else {
      const { width, depth } = place;
      const bed = Array.from({length:28},(_,i) => {
        const phase = i/28*Math.PI*2, r = 1+.07*Math.cos(phase*3+.8);
        const u = r*width/2*Math.cos(phase), v = r*depth/2*Math.sin(phase);
        return { x:x+u*Math.cos(angle)-v*Math.sin(angle),z:z+u*Math.sin(angle)+v*Math.cos(angle) };
      });
      add('fountainStone',[bed],y-.08,.52);
      add('planting',[bed.map(point=>({ x:x+(point.x-x)*.86,z:z+(point.z-z)*.82 }))],y+.44,.17);
      for (let i=0;i<Math.floor(width*2.8);i++) {
        const phase = i*2.39996322973+angle, r = Math.sqrt((i+.5)/(width*2.8));
        const u=width*.38*Math.cos(phase)*r,v=depth*.31*Math.sin(phase)*r;
        const dx=x+u*Math.cos(angle)-v*Math.sin(angle),dz=z+u*Math.sin(angle)+v*Math.cos(angle);
        add(i%3===2?'plazaFlowers':'planting',[circle(dx,dz,.19+.12*Math.abs(Math.sin(phase)),7)],y+.55,.19+(i%3)*.17);
      }
      const edge=depth*.5+.28;
      const bx=x+Math.sin(angle)*edge,bz=z-Math.cos(angle)*edge;
      add('seat',[rect(bx,bz,angle,width*.72,.43)],y+.39,.12);
      for (const sign of [-1,1]) {
        const span=sign*width*.28;
        add('structure',[rect(bx+Math.cos(angle)*span,bz+Math.sin(angle)*span,angle,.15,.37)],y-.05,.45);
      }
    }
  }
  return { program:'plaza', solids, panels, places };
}

export function amenitySite(program, pavedRings, fit, ground, seed) {
  const solids = [], panels = [];
  const add = (kind, rings, y, height, base, roof) => solids.push(amenitySolid(kind, rings, y, height, base, roof));
  const shelter = program === 'transit';
  const swimming = program === 'pool';
  const pad = fit(shelter ? transitSizes : swimming ? poolSizes : [[16, 9], [11, 6], [7, 4], [4, 3]], shelter);
  const result = { program, solids, panels };
  if (swimming && !pad) return result;
  if (program === 'plaza') for (const rings of pavedRings) {
    add('paving', rings, 0, .14, (x, z) => ground(x, z) - .08, (x, z) => ground(x, z) + .14);
    solids.at(-1).groundFollowing = true;
  }
  if (!pad) return result;

  const { width, depth } = pad;
  const flip = !shelter && seed % 2 ? -1 : 1;
  const point = (u, v) => pad.point(u * flip, v * flip);
  const w = width / 2, d = depth / 2;
  const padRing = spanRing([-w, w, -d, d], point);
  const y = Math.max(...padRing.map(p => ground(p.x, p.z)), ground(point(0, 0).x, point(0, 0).z));
  const padBase = (x, z) => Math.min(-.08, ground(x, z) - y - .08);
  const box = (kind, span, floor, height) => add(kind, [spanRing(span, point)], y + floor, height);
  if (shelter) {
    const station = width >= 14;
    result.variant = station ? 'station' : 'stop';
    add('paving', [padRing], y, .19, padBase);
    if (width < 2) {
      box('structure', [-.06, .06, -.06, .06], .19, 2.45);
      box('marker', [-.32, .32, -.09, .09], 1.85, .56);
      return result;
    }
    const crown = station ? 4.35 : 2.95;
    const post = station ? .13 : .075;
    const back = d * .72;
    const ends = station ? [-w * .83, 0, w * .83] : [-w * .74, w * .74];
    for (const u of ends) for (const v of station ? [-back, back] : [back]) {
      box('structure', [u - post, u + post, v - post, v + post], .19, crown - .19);
    }
    box('canopy', [-w * .92, w * .92, -d * .85, d * .9], crown, station ? .37 : .20);
    if (station) {
      box('canopy', [-w * .92, w * .92, -d * .85, -d * .76], crown - .26, .27);
      for (const direction of [-1, 1]) {
        const u = direction * w * .44;
        box('marker', [u - .64, u + .64, -d * .88, -d * .82], crown - .19, .31);
      }
    }
    const screen = [-w * .65, w * .65, back - .05, back + .03];
    box('glass', screen, .62, Math.min(1.95, crown - 1));
    const bench = Math.min(2.4, w * .48);
    box('seat', [-bench, bench, back - .55, back - .13], .60, .15);
    for (const u of [-bench * .75, bench * .75]) box('structure', [u - .09, u + .09, back - .52, back - .21], .19, .41);
    box('structure', [w * .81, w * .87, -d * .83, -d * .78], .19, 2.55);
    box('marker', [w * .73, w * .95, -d * .87, -d * .74], 2.12, .43);
    return result;
  }
  if (swimming) {
    // The deck surrounds a recessed basin. Its water and lane marks are presentation surfaces.
    const basinU = w - Math.min(1.75, width * .18), basinV = d - Math.min(1.5, depth * .24);
    const basin = spanRing([-basinU, basinU, -basinV, basinV], point);
    add('coping', [padRing, basin.slice().reverse()], y, .54, padBase);
    add('coping', [basin], y, .18, padBase);
    box('water', [-basinU, basinU, -basinV, basinV], .35, .025);
    const laneCount = Math.max(2, Math.floor(basinV * 2 / 2.15));
    for (let i = 1; i < laneCount; i++) {
      const v = -basinV + 2 * basinV * i / laneCount;
      box('lanes', [-basinU * .94, basinU * .94, v - .045, v + .045], .382, .018);
    }
    for (const [i, depth] of [.37, .26, .18].entries()) {
      box('coping', [basinU - (i + 1) * .23, basinU - i * .23, -basinV, -basinV + .94], .30, depth * .65);
    }
    const shade = Math.min(3.6, w * .80);
    const side = d - .2;
    for (const u of [-shade, shade]) box('structure', [u - .08, u + .08, side - .17, side - .01], .54, 2.22);
    box('canopy', [-shade - .24, shade + .24, d - 1.02, d - .07], 2.76, .18);
    result.length = basinU * 2;
    return result;
  }

  // Preserve an open centre and place seat walls and planting to one side.
  const stage = spanRing([-w, w, d * .15, d], point);
  add('coping', [stage], y, .27, padBase);
  box('coping', [-w * .86, w * .86, d * .36, d * .97], .27, .31);
  box('planting', [-w * .77, w * .77, d * .60, d * .90], .58, .11);
  for (const sign of [-1, 1]) {
    const u = sign * w * .53, span = Math.min(1.4, w * .22);
    box('seat', [u - span, u + span, d * .32, d * .49], .59, .10);
  }
  return result;
}

export function amenityBuilding(program, forms, fits) {
  const solids = [], panels = [];
  for (const form of forms) {
    const ring = form.polygon;
    const orientation = facadeOrientation(ring);
    const sides = ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length];
      return { a, b, run: Math.hypot(b.x - a.x, b.z - a.z) };
    }).filter(({ run }) => run >= 4).sort((a, b) => b.run - a.run);
    for (const { a, b, run } of program === 'museum' ? sides.slice(0, 1) : sides) {
      const nx = orientation * (b.z - a.z) / run, nz = -orientation * (b.x - a.x) / run;
      const point = (t, offset = 0) => ({ x: a.x + (b.x - a.x) * t + nx * offset, z: a.z + (b.z - a.z) * t + nz * offset });
      const roof = Math.min(...[.12, .5, .88].map(t => form.roofAt(point(t))));
      const pane = (kind, l, r, low, high, projection = .04) => {
        if (high - low < .04) return;
        const [f, g] = [point(l, projection), point(r, projection)];
        panels.push({ kind, positions: [f.x, form.y + low, f.z, g.x, form.y + low, g.z,
          g.x, form.y + high, g.z, f.x, form.y + high, f.z], indices: [0, 1, 2, 0, 2, 3] });
      };
      if (program === 'museum') {
        const width = Math.min(.44, 8.4 / run), side = (1 - width) / 2, cap = Math.min(5.2, roof - .5);
        pane('bronze', side - .026, 1 - side + .026, .08, cap);
        pane('entry', side + .022, 1 - side - .022, .18, cap - .48, .066);
        const hood = [point(side - .033, -.18), point(1 - side + .033, -.18), point(1 - side + .033, .96), point(side - .033, .96)];
        if (fits(hood)) solids.push(amenitySolid('bronze', [hood], form.y + cap, .31));
        if (run >= 9) for (const position of [.26, .5, .74]) {
          const half = Math.min(.07, 1.45 / run);
          const light = [point(position - half, -3.8), point(position + half, -3.8),
            point(position + half, -5.3), point(position - half, -5.3)];
          if (!fits(light, form)) continue;
          solids.push(amenitySolid('rooflight', [light], form.y, 0,
            (x, z) => form.roofAt({ x, z }) - .085, (x, z) => form.roofAt({ x, z }) + .52));
        }
        continue;
      }
      const rows = Math.min(3, Math.max(1, Math.floor(roof / 3.35)));
      const divisions = Math.max(2, Math.round(run / 2.7));
      for (let level = 0; level < rows; level++) {
        const sill = .62 + 3.35 * level, head = Math.min(sill + 2.43, roof - .46);
        pane('glass', .09, .91, sill, head);
        pane('frame', .062, .938, head, head + .18);
        pane('frame', .062, .938, sill - .15, sill);
        for (let mullion = 0; mullion <= divisions; mullion++) {
          const t = .09 + .82 * mullion / divisions, spacing = .072 / run;
          pane('frame', t - spacing, t + spacing, sill, head, .072);
        }
      }
    }
  }
  return { program, solids, panels };
}
