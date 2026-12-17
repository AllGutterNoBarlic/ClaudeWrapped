// How big your project folders really are: every file in them, like a folder's Properties window counts it.
// Builds, packaged games, dependencies and git history all count, sorted into kinds so you can see what's what.
import fs from "node:fs";
import path from "node:path";
import { normPath } from "./paths.mjs";
import { langOf } from "./collect.mjs";

const DEPS = new Set(["node_modules", ".venv", "venv", "env", "site-packages", "library", ".gradle", "pods", "vendor", "packages", ".pnpm-store", "__pycache__", ".godot", ".import", ".cache", ".next", ".nuget", "deriveddata", "temp", "logs", ".dart_tool", ".pub-cache", "intermediate", "deriveddatacache", "saved"]);
const BUILDS = new Set(["build", "builds", "binaries", "dist", "out", "obj", "target", "export", "exports", "release", "releases", "publish", "artifacts"]);
const PACKAGED = /\.(exe|msi|dll|pdb|pch|lib|ilk|pck|apk|aab|ipa|dmg|app|appimage|deb|rpm|zip|7z|rar|tar|gz|so|dylib|wasm|unitypackage)$/i;
const MODELS = /\.(safetensors|ckpt|pt|pth|gguf|ggml|onnx|h5|tflite|pb|bin|npy|npz|f16|f32|bf16|fp16|u8|u16|u32|i16|i32|parquet|arrow|tfrecord|engine|lora|mlmodel)$/i;
const MODEL_DIRS = new Set(["models", "model", "checkpoints", "weights", "loras", "embeddings", "huggingface", "data", "datasets"]); // non-code files in here are models or data
const JUNK = new Set(["desktop.ini", "thumbs.db", ".ds_store"]); // files the OS drops in folders, not part of any project
const MEDIA = /\.(mp4|mov|mkv|avi|webm|m4v|insv|insp|mxf|braw|r3d|wav|mp3|flac|ogg|m4a|aac|opus|aiff?|mid|png|jpe?g|gif|webp|bmp|tiff?|tga|dds|ktx2?|exr|hdr|heic|dng|cr2|arw|psd|kra|blend|fbx|obj|glb|gltf|ply|stl|3mf|usdz?|abc|vdb|ttf|otf)$/i;

// What a file is, from the first special folder on its way down (or its extension).
function kindOf(rel, name) {
  let modelDir = false;
  for (const seg of rel) {
    const s = seg.toLowerCase();
    if (s === ".git") return "git";
    if (DEPS.has(s)) return "deps";
    if (BUILDS.has(s)) return "builds";
    if (MODEL_DIRS.has(s)) modelDir = true;
  }
  if (PACKAGED.test(name)) return "builds";
  if (MODELS.test(name)) return "models";
  if (MEDIA.test(name)) return "media";
  return modelDir && !CODE.has(langOf(name)) ? "models" : "yours";
}

const CODE = new Set(["TypeScript", "JavaScript", "Python", "C#", "GDScript", "HTML", "CSS", "Rust", "Go", "Java", "Kotlin", "Swift", "C++", "C/C++", "C", "Lua", "Dart", "Ruby", "PHP", "Shell", "PowerShell", "Vue", "Svelte", "Shaders", "Zig", "Elixir", "Haskell", "Scala", "Julia", "R", "Objective-C"]);
const an = (s) => (/^[AEIOU]/i.test(s) ? "an " : "a ") + s;

// A short guess at what a project is, from the files that give it away (project.godot, package.json...).
// Looks in the folder and one level down. Falls back to its main programming language.
function guessType(root, langBytes, kinds) {
  const dirs = [root];
  try { for (const e of fs.readdirSync(root, { withFileTypes: true })) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && dirs.length < 40) dirs.push(path.join(root, e.name)); } catch {}
  const names = new Map(dirs.map((d) => { try { return [d, fs.readdirSync(d)]; } catch { return [d, []]; } }));
  const find = (test) => dirs.find((d) => names.get(d).some(test));
  const has = (f) => find((n) => n.toLowerCase() === f.toLowerCase());
  if (has("project.godot")) return "a Godot game";
  if (find((n) => /\.uproject$/i.test(n))) return "an Unreal project";
  const unity = dirs.find((d) => names.get(d).includes("ProjectSettings") && names.get(d).includes("Assets"));
  if (unity) return "a Unity game";
  if (has("pubspec.yaml")) return "a Flutter app";
  const pkgDir = has("package.json");
  if (pkgDir) {
    let deps = {};
    try { const j = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")); deps = { ...j.dependencies, ...j.devDependencies }; } catch {}
    const d = (k) => Object.prototype.hasOwnProperty.call(deps, k);
    if (d("electron")) return "an Electron app";
    if (d("expo") || d("react-native")) return "a React Native app";
    if (d("next")) return "a Next.js site";
    if (d("phaser") || d("pixi.js") || d("kaboom") || d("excalibur")) return "a browser game";
    if (d("three")) return "a three.js project";
    if (d("react")) return "a React app";
    if (d("vue")) return "a Vue app";
    if (d("svelte") || d("@sveltejs/kit")) return "a Svelte app";
    if (d("discord.js")) return "a Discord bot";
    return langBytes.TypeScript > (langBytes.JavaScript || 0) ? "a TypeScript project" : "a JavaScript project";
  }
  if (has("Cargo.toml")) return "a Rust project";
  if (has("go.mod")) return "a Go project";
  if (find((n) => /\.(sln|csproj)$/i.test(n))) return "a C# project";
  if (has("CMakeLists.txt")) return "a C++ project";
  if (has("pyproject.toml") || has("requirements.txt") || has("setup.py")) return "a Python project";
  const code = Object.entries(langBytes).filter(([l]) => CODE.has(l)).sort((a, b) => b[1] - a[1])[0];
  if (code) return code[0] === "HTML" ? "a web page" : code[0] === "Shaders" ? "a shader experiment" : an(`${code[0]} project`);
  if (kinds.media > 0 && kinds.media >= kinds.yours) return "a folder of pictures, video and sound";
  if (kinds.models > 0) return "a folder of AI models";
  return "a folder of notes";
}

// The parts of a folder's measurements the awards card shows. No file names, just kinds and extensions.
function summary(root, m) {
  const ext = Object.entries(m.ext).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const kinds = Object.fromEntries(Object.entries(m.kinds).filter(([, b]) => b > 0));
  const mine = Object.entries(m.extYours).sort((a, b) => b[1] - a[1])[0]; // what the "everything else" mostly is
  return { name: path.posix.basename(root), bytes: m.bytes, files: m.files, type: guessType(root, m.lang, m.kinds), kinds, ext, big: m.big, mostlyOther: mine && mine[1] >= m.kinds.yours * 0.5 ? mine[0] : null };
}

// paths: project folders. Folders inside other folders in the list are only counted once.
// Stops after `budgetMs` and says so, so a giant drive can't stall the whole run.
export function measureFolders(paths, { budgetMs = 180000, log = () => {} } = {}) {
  const t0 = Date.now();
  const norm = [...new Set(paths.filter(Boolean).map((p) => normPath(p)))].sort();
  const roots = norm.filter((k) => !norm.some((q) => q !== k && k.toLowerCase().startsWith(q.toLowerCase() + "/")));
  const total = { files: 0, bytes: 0, folders: 0, kinds: { yours: 0, media: 0, models: 0, builds: 0, deps: 0, git: 0 }, biggestFile: 0, partial: false };
  const each = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    total.folders++;
    // per folder: size, kinds, which extensions take the space, code languages, and its biggest file's extension
    const m = { bytes: 0, files: 0, kinds: { yours: 0, media: 0, models: 0, builds: 0, deps: 0, git: 0 }, ext: {}, extYours: {}, lang: {}, big: { ext: "", bytes: 0 } };
    const stack = [[root, []]];
    while (stack.length) {
      if (Date.now() - t0 > budgetMs) { total.partial = true; break; }
      const [dir, rel] = stack.pop();
      let ents;
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        if (e.isSymbolicLink()) continue; // links and junctions point at things counted elsewhere (or loops)
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { stack.push([p, [...rel, e.name]]); continue; }
        if (!e.isFile() || JUNK.has(e.name.toLowerCase())) continue;
        let size = 0;
        try { size = fs.statSync(p).size; } catch { continue; }
        const kind = kindOf(rel, e.name), x = path.extname(e.name).toLowerCase() || "(none)";
        total.files++; total.kinds[kind] += size; m.files++; m.bytes += size; m.kinds[kind] += size;
        m.ext[x] = (m.ext[x] || 0) + size;
        if (kind === "yours") m.extYours[x] = (m.extYours[x] || 0) + size;
        if (kind === "yours" || kind === "media") { const l = langOf(e.name); m.lang[l] = (m.lang[l] || 0) + size; }
        if (size > m.big.bytes) m.big = { ext: x, bytes: size };
        if (size > total.biggestFile) total.biggestFile = size;
      }
    }
    total.bytes += m.bytes;
    if (m.files) each.push(summary(root, m)); else total.empty = (total.empty || 0) + 1;
    if (total.partial) { log("  Stopped measuring project folders early: they're huge. The size shown is what it got through."); break; }
  }
  each.sort((a, b) => b.bytes - a.bytes);
  total.top = each.slice(0, 5); // the heavyweights
  total.bottom = each.length > 5 ? each.slice(-5).reverse() : []; // the featherweights, smallest first
  total.seconds = Math.round((Date.now() - t0) / 1000);
  return total;
}
