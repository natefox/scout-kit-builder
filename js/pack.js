/* Packs a kit into a 3mf, in the browser: the same plates, slots and settings as tools/make_3mf.py --public of the CAD project.
   P = data/print.json (parts, settings, numbers), kit = the page's kit config. No dependencies.
     ScoutPack.items(P, kit, vehicle)            what gets printed: one entry per copy, with colour, plastic and moulded-in lights
     ScoutPack.plan(P, items, spools)            slots and plates; spools = the kit's "filaments", for their names
     ScoutPack.build(P, items, meshes, plan)     -> Uint8Array of the 3mf, a Bambu Studio / OrcaSlicer project
     ScoutPack.plain(P, items, meshes, plan, about)  -> Uint8Array of a zip for every other slicer: one plain 3mf per plate and a list of the settings
   meshes: { path: {v: Float32Array xyz, f: Uint32Array corners} } in print pose; ScoutPack.mesh(bytes) decodes a file of print/. */
const ScoutPack = (() => {
  "use strict";
  const clean = (s) => s.replace(/[<>:;/\\|?*"&]/g, "-");
  const title = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  // (randomUUID is missing on a plain http address, like a phone looking at the page on your computer)
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));

  // ---------- which parts, in which colour and plastic (make_3mf.apply_kit + select) ----------
  function items(P, kit, vehicle) {
    const opt = { ...P.options };
    for (const [k, o] of Object.entries(kit.options || {})) if (k in opt) opt[k] = typeof o === "string" ? o : o.choice;
    const colours = kit.colours || {}, partColours = kit.part_colours || {}, partMats = kit.part_materials || {};
    const chosen = (q) => Object.entries({ ...(q.option ? { [q.option]: q.variant } : {}), ...q.needs }).every(([k, v]) => opt[k] === v);
    const role = (q) => (q.filament === "tpu" && q.material !== "TPU" && !colours.tpu ? "black" : q.filament);      // a rigid tyre: the kit's black
    const colour = (q) => (partColours[q.id] || colours[role(q)] || P.filament[role(q)]).toLowerCase();
    const material = (q) => { const m = partMats[q.id] || kit.material; return q.materials.includes(m) ? m : q.material; };
    const V = P.vehicles[vehicle], byId = Object.fromEntries(V.parts.map((q) => [q.id, q])), out = [];
    // does it print as a piece of a bigger part? the same rule as moulded() in build.py: "ams" own colour, "paint" the host's, "same" they match anyway
    const like = (a, b) => colour(a) === colour(b) && material(a) === material(b);
    const how = (q) => { if (!q.mold) return ""; const w = q.mold.when;
      if (w === "same") return opt.wheels === "one" && V.parts.every((p) => !(p.mold && p.stl === q.stl && chosen(p)) || like(p, byId[p.mold.host])) ? "same" : "";
      return opt.lights === "separate" || (w === "ams" && opt.lights !== "ams") ? "" : opt.lights; };
    for (const d of V.files) {
      const use = V.parts.filter((q) => q.stl === d.stl && chosen(q) && !how(q));
      if (!use.length) continue;
      const molds = (d.molds || []).map((m) => ({ ...m, colour: colour(byId[m.id]), use: chosen(byId[m.id]) ? how(byId[m.id]) : "" })).filter((m) => m.use);
      for (let i = 0; i < use.length; i++) out.push({ ...d, colour: colour(use[0]), material: material(use[0]), molds });
    }
    return out;
  }

  // ---------- slots ----------
  const key = (colour, material) => colour + "|" + material;
  const ownKey = (it) => key(it.colour, it.material);
  // the moulded-in lights an object is really printed with: [mold, slot]
  // (fill: the host's own colour behind a coloured skin; it comes first, the skin wins where they overlap)
  const inserts = (it) => it.molds.flatMap((m) => [...(m.use === "ams" && m.fill ? [[{ ...m, ...m.fill, lines: {}, filament: it.filament, label: m.label + ", backing" }, ownKey(it)]] : []),
    ...(m.use !== "paint" || m.paint ? [[m, m.use === "ams" ? key(m.colour, it.material) : ownKey(it)]] : [])]);
  // the object with everything that prints on it: a tyre is wider than the rim that carries it
  const outline = (it) => { const bs = [it.box, ...inserts(it).map(([m]) => m.box)]; return [0, 1].map((e) => [0, 1, 2].map((c) => (e ? Math.max : Math.min)(...bs.map((b) => b[e][c])))); };
  function slotName(P, names, k, role) {
    const mat = k.split("|")[1];
    if (names[k]) { const own = clean(names[k].replace(/[^ -~]/g, "-")); return own.toLowerCase().includes(mat.toLowerCase()) ? own : `${own} ${mat}`; }
    return `${P.colour_names[role] || title(role)} ${mat}`;
  }

  // ---------- plates ----------
  const bounds = ([lo, hi]) => ({ lo, hi, size: hi.map((h, c) => h - lo[c]) });
  const brim = (it) => ((it.process.brim_type || "no_brim") !== "no_brim" ? +(it.process.brim_width || 0) : 0);
  // shelves, tallest first, only as wide as a square cluster needs
  function layout(N, boxes) {
    const { BED, EDGE, SPACING } = N, order = boxes.map((_, i) => i).sort((a, b) => boxes[b][1] - boxes[a][1]);
    const rowmax = Math.min(BED - EDGE, EDGE + Math.max(Math.max(...boxes.map((b) => b[0])), 1.15 * Math.sqrt(boxes.reduce((s, [w, h]) => s + (w + SPACING) * (h + SPACING), 0))));
    const pos = []; let plate = 0, x = EDGE, y = EDGE, rowh = 0;
    for (const i of order) {
      const [w, h] = boxes[i];
      if (x + w > rowmax) { x = EDGE; y += rowh + SPACING; rowh = 0; }
      if (y + h > BED - EDGE) { plate++; x = EDGE; y = EDGE; rowh = 0; }
      pos[i] = [plate, x + w / 2, y + h / 2]; x += w + SPACING; rowh = Math.max(rowh, h);
    }
    return [pos, plate + 1];
  }
  // lower left corner of a free place for the prime tower, as near to the parts as it gets
  function towerSpot(N, rects) {
    const [w, h] = N.TOWER, sum = (f) => rects.reduce((s, q) => s + f(q), 0) / 2 / rects.length, cx = sum((q) => q[0] + q[2]), cy = sum((q) => q[1] + q[3]);
    let best = null;
    for (let x = N.TOWER_AT[0]; x <= N.BED - N.TOWER_AT[1]; x += 3) for (let y = N.TOWER_AT[0]; y <= N.BED - N.TOWER_AT[1]; y += 3)
      if (rects.every(([a, b, c, d]) => x + w + 4 <= a || x - 4 >= c || y + h + 4 <= b || y - 4 >= d)) {
        const q = Math.hypot(x + w / 2 - cx, y + h / 2 - cy); if (!best || q < best[0]) best = [q, x, y];
      }
    return best && best.slice(1);                    // null: no room
  }
  // the box the layout packs: the object, its brim, and what its supports need beyond the usual SPACING (never wider than the bed)
  const room = (N, it, b) => [0, 1].map((c) => { const own = b.size[c] + 2 * brim(it), pad = it.supports ? Math.max(0, N.SUPPORT_REACH[c] - N.SPACING / 2) : 0; return Math.max(own, Math.min(own + 2 * pad, N.BED - 2 * N.EDGE)); });
  // pack these items -> one Map(item index -> [x, y]) per plate, each plate's group centred on the bed
  function place(N, idx, its, box) {
    const [pos, n] = layout(N, idx.map((i) => room(N, its[i], box[i]))), out = [];
    for (let k = 0; k < n; k++) {
      const on = idx.map((i, q) => [i, pos[q]]).filter(([, p]) => p[0] === k), e = (i, c) => box[i].size[c] / 2 + brim(its[i]);
      const mid = [0, 1].map((c) => (Math.min(...on.map(([i, p]) => p[c + 1] - e(i, c))) + Math.max(...on.map(([i, p]) => p[c + 1] + e(i, c)))) / 2);
      out.push(new Map(on.map(([i, p]) => [i, [p[1] + (N.BED / 2 - mid[0]), p[2] + (N.BED / 2 - mid[1])]])));
    }
    return out;
  }
  // [places, tower spot]: the group stays in the middle if a prime tower fits beside it there, else it slides to an edge of the bed
  const SLIDES = [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0], [1, 1], [1, 2], [2, 1], [2, 2]];          // per axis: 0 stay, 1 to the low edge, 2 to the high edge
  function withTower(N, at, reach) {
    const rects = [...at].map(([i, [x, y]]) => [x - reach(i, 0), y - reach(i, 1), x + reach(i, 0), y + reach(i, 1)]);
    const by = [0, 1].map((c) => { const lo = Math.min(...rects.map((q) => q[c])), hi = Math.max(...rects.map((q) => q[c + 2])); return hi - lo <= N.BED - 2 * N.EDGE ? [0, N.EDGE - lo, N.BED - N.EDGE - hi] : [0, 0, 0]; });
    for (const [sx, sy] of SLIDES) {
      const dx = by[0][sx], dy = by[1][sy], spot = towerSpot(N, rects.map(([a, b, c, d]) => [a + dx, b + dy, c + dx, d + dy]));
      if (spot) return [new Map([...at].map(([i, [x, y]]) => [i, [x + dx, y + dy]])), spot];
    }
    return [at, null];
  }
  // The plates of one spool: [places, tower spot or null]. A plate that changes colour needs room for a prime tower: where one is too full
  // (body, chassis and roof all black), the objects with coloured lights get plates without the others, then one each.
  function platesOf(N, idx, its, box) {
    const colours = idx.filter((i) => inserts(its[i]).some(([, k]) => k !== ownKey(its[i]))), rest = idx.filter((i) => !colours.includes(i));
    const reach = (i, c) => box[i].size[c] / 2 + brim(its[i]) + (its[i].supports ? N.SUPPORT_REACH[c] : 0);
    for (const groups of [[idx], [colours, rest], [...colours.map((i) => [i]), rest]]) {
      const out = groups.filter((g) => g.length).flatMap((g) => place(N, g, its, box)).map((at) => {
        const multi = [...at.keys()].some((i) => colours.includes(i));
        return [...(multi ? withTower(N, at, reach) : [at, null]), multi];
      });
      if (out.every(([, spot, multi]) => spot || !multi)) return out;
    }
    throw new Error("no room for a prime tower on a plate that changes colour");
  }

  function plan(P, its, spools = []) {
    const N = P.numbers, slots = [], role = {}, names = Object.fromEntries(spools.filter((f) => f.name).map((f) => [key(f.colour.toLowerCase(), f.material), f.name]));
    for (const it of its) { const k = ownKey(it); role[k] ??= it.filament; if (!slots.includes(k)) slots.push(k); }
    const own = slots.length;                         // slots with plates of their own; the lights' colours may add more behind them
    for (const it of its) for (const [m, k] of inserts(it)) { role[k] ??= m.filament; if (!slots.includes(k)) slots.push(k); }
    const box = its.map((it) => bounds(outline(it))), plates = [], at = [];
    for (let s = 0; s < own; s++) {
      const idx = its.map((_, i) => i).filter((i) => ownKey(its[i]) === slots[s]);
      for (const [where, spot] of platesOf(N, idx, its, box)) {
        for (const [i, p] of where) at[i] = [plates.length, ...p];
        plates.push({ slot: s, items: [...where.keys()], tower: spot || [N.BED - 91, N.BED - 60] });
      }
    }
    const count = {};
    for (const pl of plates) {
      const base = slotName(P, names, slots[pl.slot], role[slots[pl.slot]]); count[base] = (count[base] || 0) + 1;
      pl.used = [...new Set([pl.slot, ...pl.items.flatMap((i) => inserts(its[i]).map(([, k]) => slots.indexOf(k)))])].sort((a, b) => a - b);
      pl.name = plates.filter((q) => q.slot === pl.slot).length === 1 ? base : `${base} ${count[base]}`;
      const more = pl.used.filter((k) => k !== pl.slot);
      if (more.length) pl.name += " + " + more.map((k) => (names[slots[k]] ? slotName(P, names, slots[k], "") : role[slots[k]])).join(" + ");
    }
    return { slots, role, names, plates, at, box, slotNames: slots.map((k) => slotName(P, names, k, role[k])) };
  }

  // ---------- the 3mf ----------
  const HEAD = (ns) => `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${ns}>\n`;
  function meshXml(ns, id, m, sh) {
    const v = [], f = [];
    for (let i = 0; i < m.v.length; i += 3) v.push(`<vertex x="${(m.v[i] + sh[0]).toFixed(5)}" y="${(m.v[i + 1] + sh[1]).toFixed(5)}" z="${(m.v[i + 2] + sh[2]).toFixed(5)}"/>`);
    for (let i = 0; i < m.f.length; i += 3) f.push(`<triangle v1="${m.f[i]}" v2="${m.f[i + 1]}" v3="${m.f[i + 2]}"/>`);
    return `${HEAD(ns)} <resources>\n  <object id="${id}" p:UUID="${uuid()}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${f.join("")}</triangles></mesh></object>\n </resources>\n <build/>\n</model>`;
  }
  const IDENT = '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n';
  const stat = (n) => `      <mesh_stat face_count="${n}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>\n`;

  // mm3 purged when the colour changes from a to b: the same rule as flush() in tools/make_3mf.py
  const lum = (c) => 2126 * parseInt(c.slice(1, 3), 16) + 7152 * parseInt(c.slice(3, 5), 16) + 722 * parseInt(c.slice(5, 7), 16);
  const flush = (a, b) => 280 + 10 * Math.floor(Math.max(0, lum(b) - lum(a)) * 30 / 2550000);

  function settings(P, pl) {
    const ps = structuredClone(P.settings), mats = pl.slots.map((k) => k.split("|")[1]), n = mats.length, nv = ps.filament_extruder_variant.length;
    const ams = pl.plates.some((q) => q.used.length > 1);
    if (ams) Object.assign(ps, { enable_prime_tower: "1", flush_into_infill: "1", flush_into_support: "1", wipe_tower_x: pl.plates.map((q) => String(q.tower[0] + 5)), wipe_tower_y: pl.plates.map((q) => String(q.tower[1] + 5)) });
    for (const k of Object.keys(P.filaments[mats[0]])) ps[k] = mats.flatMap((m) => P.filaments[m][k]);
    const cols = pl.slots.map((k) => k.split("|")[0]), rep = (x, k) => Array(k).fill(x);
    ps.filament_self_index = mats.flatMap((_, i) => rep(String(i + 1), nv));
    ps.filament_colour = cols; ps.filament_multi_colour = cols; ps.filament_colour_type = rep("2", n); ps.filament_map = rep("1", n); ps.filament_nozzle_map = rep("0", n);
    ps.flush_volumes_matrix = cols.flatMap((a, i) => cols.map((b, j) => (i === j ? "0" : String(flush(a, b))))); ps.flush_multiplier = ["1"]; ps.flush_volumes_vector = rep("140", 2 * n);
    const d = P.settings.different_settings_to_system;            // [process, one per slot, printer]
    const own = new Set([...d[0].split(";").filter(Boolean), ...P.changed.process, ...(ams ? ["enable_prime_tower", "flush_into_infill"] : [])]);
    ps.different_settings_to_system = [[...own].sort().join(";"), ...mats.map((m) => P.changed.filament[m]), d[d.length - 1]];
    return ps;
  }

  // the main settings are on every part too: a slicer that is told to use another printer loads that printer's process, but a part keeps its own
  // a part that wants no purging into its support towers also gets them in its own color (tools/make_3mf.py one_color)
  const oneColor = (it, slot) => (it.process.flush_into_support === "0" ? { support_filament: slot, support_interface_filament: slot } : {});
  const ownSettings = (P, it) => ({ ...P.on_parts, ...(it.supports ? P.on_supported : {}), ...it.process });

  async function build(P, its, meshes, pl, progress = () => {}) {
    const N = P.numbers, ns = P.ns, ncols = Math.max(1, Math.ceil(Math.sqrt(pl.plates.length))), zip = new Zip();
    const files = [], build_ = [], objs = [];
    for (let i = 0; i < its.length; i++) {
      const it = its[i], m = meshes[it.mesh], b = pl.box[i], sh = [-(b.lo[0] + b.hi[0]) / 2, -(b.lo[1] + b.hi[1]) / 2, -b.lo[2]], mid = 2 * i + 1, oid = 2 * i + 2;
      const [plate, cx, cy] = pl.at[i], ox = (plate % ncols) * N.PLATE_PITCH, oy = -Math.floor(plate / ncols) * N.PLATE_PITCH, nf = m.f.length / 3;
      files.push([mid, oid]); await zip.add(`3D/Objects/object_${mid}.model`, meshXml(ns, mid, m, sh));
      const extra = [];                              // moulded-in lights: more solid pieces of the same object
      for (const [k, [mo, slot]] of inserts(it).entries()) {
        const q = meshes[mo.mesh], eid = 200000 + 100 * i + k;
        files.push([eid, oid]); await zip.add(`3D/Objects/object_${eid}.model`, meshXml(ns, eid, q, sh));
        extra.push(`    <part id="${eid}" subtype="normal_part">\n      <metadata key="name" value="${clean(mo.label)}"/>\n${IDENT}      <metadata key="extruder" value="${pl.slots.indexOf(slot) + 1}"/>\n${Object.entries(mo.lines).map(([a, b]) => `      <metadata key="${a}" value="${b}"/>\n`).join("")}${stat(q.f.length / 3)}    </part>\n`);
      }
      build_.push(`  <item objectid="${oid}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 ${(ox + cx).toFixed(4)} ${(oy + cy).toFixed(4)} 0" printable="1"/>`);
      const label = (it.label || it.stl).replace(/"/g, "'").replace(/&/g, "and").replace(/[<>:;/\\|?*]/g, "-");
      objs.push(`  <object id="${oid}">\n    <metadata key="name" value="${it.stl}"/>\n    <metadata key="extruder" value="${pl.slots.indexOf(ownKey(it)) + 1}"/>\n    <metadata face_count="${nf}"/>\n`
        + (it.supports ? '    <metadata key="enable_support" value="1"/>\n    <metadata key="support_type" value="tree(auto)"/>\n' : "")
        + Object.entries({ ...ownSettings(P, it), ...oneColor(it, pl.slots.indexOf(ownKey(it)) + 1) }).map(([k, v]) => `    <metadata key="${k}" value="${v}"/>\n`).join("")
        + `    <part id="${mid}" subtype="normal_part">\n      <metadata key="name" value="${label}"/>\n${IDENT}${stat(nf)}    </part>\n${extra.join("")}  </object>`);
      progress((i + 1) / its.length);
    }
    const comps = new Map();
    for (const [id, oid] of files) comps.set(oid, [...(comps.get(oid) || []), `<component p:path="/3D/Objects/object_${id}.model" objectid="${id}" p:UUID="${uuid()}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`]);
    const res = [...comps].map(([oid, c]) => `  <object id="${oid}" p:UUID="${uuid()}" type="model"><components>${c.join("")}</components></object>\n`).join("");
    await zip.add("3D/3dmodel.model", `${HEAD(ns)} <metadata name="Application">${P.application}</metadata>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n${res} </resources>\n <build p:UUID="${uuid()}">\n${build_.join("\n")}\n </build>\n</model>`);
    await zip.add("3D/_rels/3dmodel.model.rels", '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
      + files.map(([id], k) => ` <Relationship Target="/3D/Objects/object_${id}.model" Id="rel-${k + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n`).join("") + "</Relationships>");
    const plates = pl.plates.map((q, k) => `  <plate>\n    <metadata key="plater_id" value="${k + 1}"/>\n    <metadata key="plater_name" value="${q.name}"/>\n    <metadata key="locked" value="false"/>\n`
      + q.items.map((i) => `    <model_instance>\n      <metadata key="object_id" value="${2 * i + 2}"/>\n      <metadata key="instance_id" value="0"/>\n      <metadata key="identify_id" value="${100 + i}"/>\n    </model_instance>\n`).join("") + "  </plate>\n").join("");
    await zip.add("Metadata/model_settings.config", `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objs.join("\n")}\n${plates}  <assemble>\n  </assemble>\n</config>`);
    await zip.add("Metadata/project_settings.config", JSON.stringify(settings(P, pl), null, 4));
    for (const [n, t] of Object.entries(P.files)) await zip.add(n, t);
    return zip.done();
  }

  // ---------- other slicers: one plain 3mf per plate (core specification only) + the settings in words ----------
  // PrusaSlicer also reads Metadata/Slic3r_PE_model.config: which triangles are which light, and settings per object. The others ignore it.
  // (without the Version3mf tag it reads that too, but puts the lights at the corner of the bed and the part in its place)
  const PRUSA = { layer_height: "layer_height", wall_loops: "perimeters", top_shell_layers: "top_solid_layers", bottom_shell_layers: "bottom_solid_layers", sparse_infill_density: "fill_density", sparse_infill_pattern: "fill_pattern",
    wall_generator: "perimeter_generator", min_bead_width: "min_bead_width", wall_transition_angle: "wall_transition_angle", outer_wall_line_width: "external_perimeter_extrusion_width", inner_wall_line_width: "perimeter_extrusion_width",
    top_surface_line_width: "top_infill_extrusion_width", outer_wall_speed: "external_perimeter_speed", inner_wall_speed: "perimeter_speed", sparse_infill_speed: "infill_speed", internal_solid_infill_speed: "solid_infill_speed",
    brim_type: "brim_type", brim_width: "brim_width", brim_object_gap: "brim_separation", support_threshold_angle: "support_material_threshold", support_top_z_distance: "support_material_contact_distance", support_bottom_z_distance: "support_material_bottom_contact_distance", tree_support_branch_diameter_organic: "support_tree_branch_diameter", tree_support_branch_diameter_angle: "support_tree_branch_diameter_angle", support_object_xy_distance: "support_material_xy_spacing" };
  const solid = (it) => ownSettings({}, it).sparse_infill_density === "100%";
  const plateFile = (pl, k) => `plate_${String(k + 1).padStart(2, "0")}_${clean(pl.plates[k].name).replace(/[^A-Za-z0-9]+/g, "_")}.3mf`;
  async function plainPlate(P, its, meshes, pl, k) {
    const at = pl.plates[k], objs = new Map();
    for (const i of at.items) { const id = its[i].mesh; if (!objs.has(id)) objs.set(id, []); objs.get(id).push(i); }        // copies of one part: one object, placed more than once
    const res = [], items_ = [], conf = []; let id = 0;
    for (const on of objs.values()) {
      const it = its[on[0]], b = pl.box[on[0]], sh = [-(b.lo[0] + b.hi[0]) / 2, -(b.lo[1] + b.hi[1]) / 2, -b.lo[2]], v = [], f = [], vols = []; id++;
      let nv = 0, nf = 0;
      for (const [m, label, slot, lines] of [[meshes[it.mesh], it.label, ownKey(it), {}], ...inserts(it).map(([mo, s]) => [meshes[mo.mesh], mo.label, s, mo.lines])]) {
        for (let i = 0; i < m.v.length; i += 3) v.push(`<vertex x="${(m.v[i] + sh[0]).toFixed(5)}" y="${(m.v[i + 1] + sh[1]).toFixed(5)}" z="${(m.v[i + 2] + sh[2]).toFixed(5)}"/>`);
        for (let i = 0; i < m.f.length; i += 3) f.push(`<triangle v1="${m.f[i] + nv}" v2="${m.f[i + 1] + nv}" v3="${m.f[i + 2] + nv}"/>`);
        const n = m.f.length / 3; vols.push([nf, nf + n - 1, clean(label), at.used.indexOf(pl.slots.indexOf(slot)) + 1, lines]); nv += m.v.length / 3; nf += n;
      }
      res.push(`  <object id="${id}" name="${clean(it.label)}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${f.join("")}</triangles></mesh></object>\n`);
      for (const i of on) items_.push(`  <item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${pl.at[i][1].toFixed(4)} ${pl.at[i][2].toFixed(4)} 0"/>\n`);
      const own = Object.entries(ownSettings(P, it)).filter(([key]) => PRUSA[key]).map(([key, x]) => [PRUSA[key], x]);
      if (it.supports) own.push(["support_material", "1"], ["support_material_auto", "1"], ["support_material_style", "organic"]);
      conf.push(` <object id="${id}" instances_count="${on.length}">\n${[["name", clean(it.label)], ["seam_position", "rear"], ...own].map(([key, x]) => `  <metadata type="object" key="${key}" value="${x}"/>\n`).join("")}`
        + vols.map(([a, z, label, e, lines]) => `  <volume firstid="${a}" lastid="${z}">\n   <metadata type="volume" key="name" value="${label}"/>\n   <metadata type="volume" key="volume_type" value="ModelPart"/>\n${at.used.length > 1 ? `   <metadata type="volume" key="extruder" value="${e}"/>\n` : ""}${Object.entries(lines).map(([key, x]) => `   <metadata type="volume" key="${PRUSA[key]}" value="${x}"/>\n`).join("")}  </volume>\n`).join("") + " </object>\n");
    }
    const zip = new Zip(), X = '<?xml version="1.0" encoding="UTF-8"?>\n';
    await zip.add("[Content_Types].xml", `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n <Default Extension="config" ContentType="text/xml"/>\n</Types>`);
    await zip.add("_rels/.rels", `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n</Relationships>`);
    await zip.add("3D/3dmodel.model", `${X}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">\n <metadata name="slic3rpe:Version3mf">1</metadata>\n <metadata name="Title">${clean(at.name)}</metadata>\n <resources>\n${res.join("")} </resources>\n <build>\n${items_.join("")} </build>\n</model>`);
    await zip.add("Metadata/Slic3r_PE_model.config", `${X}<config>\n${conf.join("")}</config>`);
    return zip.done();
  }
  function sheet(P, its, pl, about) {
    const s = P.on_parts, q = P.on_supported, multi = pl.plates.some((x) => x.used.length > 1), L = [];
    L.push(about.title, "Unofficial fan project, made with AI and not connected to Scout Motors in any way.", about.link, "",
      "BEFORE YOU PRINT", "Open the 3mf files one at a time: each one is a full plate, already laid out. If your slicer puts it off center, move all of it together or use arrange.",
      "Use your slicer's own profile for your printer and your filament, then the settings below.", "PrusaSlicer reads the settings per part from the files (layers, walls, infill, supports, brims). Check them there. In any other slicer set them yourself.",
      "Slice every plate and look at it before you print, above all the body and the chassis.", "",
      "SETTINGS", "  Nozzle            0.4 mm", `  Layer height      ${s.layer_height} mm, first layer ${P.settings.initial_layer_print_height} mm`, `  Walls             ${s.wall_loops}`, `  Top / bottom      ${s.top_shell_layers} / ${s.bottom_shell_layers} layers`,
      `  Infill            ${s.sparse_infill_density} ${s.sparse_infill_pattern}, and 100% for the parts marked SOLID`, "  Brim              none, but for the parts marked BRIM (outside only)",
      "  Supports          only for the parts marked SUPPORTS: tree (organic), also on the part itself", `                    for overhangs flatter than ${q.support_threshold_angle} degrees (Cura counts the other way: ${90 - q.support_threshold_angle})`,
      `                    branches ${q.tree_support_branch_diameter_organic} mm thick (6 mm for the body and the bed), gap ${q.support_top_z_distance} mm above and ${q.support_bottom_z_distance} mm below`, "  Seam              at the back", `  Plate needed      ${P.numbers.BED} x ${P.numbers.BED} mm or a little less: nothing is closer than ${P.numbers.EDGE} mm to the edge`, "");
    if (multi) L.push("COLORS ON ONE PLATE", "The small lights and letters are printed into the parts in their own color. PrusaSlicer shows them as parts with their own extruder number, as listed below;",
      "put its wipe tower in a free place on the plate. Purge at least 280 mm3 per color change, or dark bands show on a light body.", "In a slicer that shows only one part, answer No to the filament question on the page's Options step and make the kit again.", "");
    L.push("PLATES");
    pl.plates.forEach((x, k) => {
      L.push(`${plateFile(pl, k)}`, `  Load: ${x.used.map((u, n) => `${x.used.length > 1 ? `${n + 1} = ` : ""}${pl.slotNames[u]} (${pl.slots[u].split("|")[0]})`).join(", ")}`);
      const n = new Map(); for (const i of x.items) { const it = its[i], t = [it.label, it.supports ? "SUPPORTS" : "", brim(it) ? `BRIM ${brim(it)} mm` : "", solid(it) ? "SOLID" : ""].filter(Boolean).join(", "); n.set(t, (n.get(t) || 0) + 1); }
      for (const [t, c] of n) L.push(`  - ${c > 1 ? `${c} x ` : ""}${t}`);
      L.push("");
    });
    return L.join("\r\n");
  }
  async function plain(P, its, meshes, pl, about, progress = () => {}) {
    const zip = new Zip(), dir = about.folder + "/";
    await zip.add(dir + "READ_ME_FIRST.txt", sheet(P, its, pl, about));
    for (let k = 0; k < pl.plates.length; k++) { await zip.add(dir + plateFile(pl, k), await plainPlate(P, its, meshes, pl, k)); progress((k + 1) / pl.plates.length); }
    return zip.done();
  }

  // ---------- zip (deflate by the browser) ----------
  const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const pipe = async (b, t) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(t)).arrayBuffer());
  class Zip {
    constructor() { this.out = []; this.dir = []; this.at = 0; }
    push(b) { this.out.push(b); this.at += b.length; }
    async add(name, text) {
      const raw = typeof text === "string" ? new TextEncoder().encode(text) : text, z = await pipe(raw, new CompressionStream("deflate-raw")), nm = new TextEncoder().encode(name);
      const h = new DataView(new ArrayBuffer(26));    // the fields the local and the central header share
      [[0, 20], [2, 0], [4, 8], [6, 0], [8, 0x21], [22, nm.length], [24, 0]].forEach(([o, v]) => h.setUint16(o, v, true));     // date: 1980-01-01
      h.setUint32(10, crc32(raw), true); h.setUint32(14, z.length, true); h.setUint32(18, raw.length, true);
      const mid = new Uint8Array(h.buffer), c = new Uint8Array(46), d = new DataView(c.buffer);
      d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); c.set(mid, 6); d.setUint32(42, this.at, true);
      this.dir.push(c, nm); this.push(Uint8Array.of(0x50, 0x4b, 3, 4)); this.push(mid); this.push(nm); this.push(z);
    }
    done() {
      const start = this.at, n = this.dir.length / 2; this.dir.forEach((b) => this.push(b));
      const e = new Uint8Array(22), d = new DataView(e.buffer);
      d.setUint32(0, 0x06054b50, true); d.setUint16(8, n, true); d.setUint16(10, n, true); d.setUint32(12, this.at - start, true); d.setUint32(16, start, true); this.push(e);
      const all = new Uint8Array(this.at); let o = 0; for (const b of this.out) { all.set(b, o); o += b.length; }
      return all;
    }
  }

  // ---------- print/*.mesh: gzip of [nv, nf] + 4 byte planes of the float32 corners + 4 byte planes of the zigzag-delta triangle indices ----------
  async function mesh(bytes) {
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await pipe(bytes, new DecompressionStream("gzip"));
    const h = new DataView(bytes.buffer, bytes.byteOffset), nv = h.getUint32(0, true) * 3, nf = h.getUint32(4, true) * 3, B = bytes.subarray(8), raw = new Uint8Array(nv * 4), f = new Uint32Array(nf);
    for (let p = 0; p < 4; p++) for (let i = 0; i < nv; i++) raw[4 * i + p] = B[p * nv + i];
    const v = new Float32Array(raw.buffer), F = B.subarray(4 * nv);
    for (let i = 0, prev = 0; i < nf; i++) { const z = (F[i] | (F[nf + i] << 8) | (F[2 * nf + i] << 16) | (F[3 * nf + i] << 24)) >>> 0; prev += (z >>> 1) ^ -(z & 1); f[i] = prev; }
    return { v, f };
  }
  const meshPaths = (its) => [...new Set(its.flatMap((it) => [it.mesh, ...inserts(it).map(([m]) => m.mesh)]))];
  return { items, plan, build, plain, mesh, meshPaths, settings };
})();
if (typeof module !== "undefined") module.exports = ScoutPack;
