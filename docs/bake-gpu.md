# GPU lighting bake

This guide bakes the room's lighting in Blender with Cycles on an NVIDIA GPU, and swaps the result
in for the realtime room. When `scene.extras.lighting` is `"baked"`, the runtime switches to
`BakedLighting` by itself: every mesh gets an unlit `MeshBasicMaterial` that keeps its texture and
vertex colors, and the scene has no lights.

The contract for the baked file is in [`room-contract.md`](room-contract.md) ("Baked GLB from
Blender"). In short: baked materials carry the light in `baseColorTexture` on `TEXCOORD_0`; the
screen, LED board, curtain and backdrop stay as they are; the file is at most 1.5 MB. The photo
seen through the window (`pnpm backdrop`) is not in the GLB: the runtime adds it over the
backdrop, so it needs nothing in Blender.

**What you end up with**: two baked atlases (the room shell and furniture in one, the interactive
props in the other), and the same nodes, names and behaviors as today.

**About labels.** The glTF import and export labels and Python parameter names below were checked
against the glTF add-on of Blender 4.2 LTS, 4.5 LTS and 5.2 LTS, and the Cycles bake panel and UV
operator labels against 4.5. Anything else says "check in your Blender version".

**Running Python in Blender.** Multi-line snippets go in the Text Editor: open the **Scripting**
workspace, click **New** in the Text Editor, paste, and click **Run Script** (Alt+P). One-line
checks go in the **Python Console** of the same workspace, which prints their result.

## 1. Prerequisites

1. **Blender 4.2 LTS or newer**; 4.5 LTS or 5.2 LTS recommended.
2. **An NVIDIA GPU with a current driver.** The Blender manual's "GPU Rendering" page lists the
   minimum driver and GPU generation for your version.
3. **Enable the GPU.** Edit › Preferences › System › Cycles Render Devices: choose **OptiX** (RTX
   cards; usually the fastest) or **CUDA**, and tick your GPU. Close Preferences.
4. **The repository**, with Node and pnpm loaded as in `CLAUDE.md`, and `pnpm install` done.
5. Bake files live in `assets-src/room/export/`, which git ignores. Keep a backup of the `.blend`
   file somewhere else.

## 2. Export the room and import it

1. In the repository:

   ```sh
   pnpm room:export-for-blender
   ```

   It writes `assets-src/room/export/room-for-blender.glb` from `src/room/assets/room.glb`, as a
   plain glTF that Blender 4.2 and later imports:
   - no `EXT_meshopt_compression` (Blender's importer reads it only from 5.2) and no
     `KHR_mesh_quantization` (it would leave odd scales on the objects);
   - every mesh object at unit scale, so lightmap texel density is even;
   - no normals, as in the site's GLB: the importer shades faces without normals flat, and the
     mesh stays connected, which keeps UV islands whole;
   - node names, Custom Properties, materials and vertex colors as in the site's GLB.

2. Start Blender: File › New › General. Select everything (A) and delete it (X).
3. File › Save As: `assets-src/room/export/room-bake.blend`. Later steps use paths relative to it
   (`//...`).
4. File › Import › glTF 2.0 (.glb/.gltf), pick `room-for-blender.glb`, and keep the defaults:
   **Shading: Use Normal Data**, **Merge Vertices** off, and (4.5 and later) **Import Scene
   Extras** on.
5. Render Properties › Color Management: **View Transform: Standard**, **Look: None**, **Exposure:
   0**, **Gamma: 1**. The site renders with no tone mapping, so Standard is what the browser
   shows; AgX or Filmic would only make the preview lie.

## 3. Check the Custom Properties

Each glTF `extras` object became Custom Properties on its object, and `scene.extras` became Custom
Properties on the scene.

1. In the Python Console:

   ```python
   {k: bpy.context.scene.get(k) for k in ("lighting", "contract")}
   ```

   Expected: `{'lighting': 'realtime', 'contract': 1}`.

2. Then:

   ```python
   sorted((o.name, o["behavior"]) for o in bpy.data.objects if "behavior" in o)
   ```

   Expected: 16 objects, all empties: `Backdrop`, `Chair`, `Curtain`, `FloorPlant`, `KeyC`,
   `KeyControlLeft`, `KeyV`, `LedScreen`, `Mug`, `Radio`, `Screen`, `ShelfPlant`, `Succulent`,
   `ToyBlock1`, `ToyBlock2`, `ToyBlock3`. Each one's mesh is a child object named `<Name>Mesh`. The
   UI shows the same under Object Properties › Custom Properties.

3. If the scene properties are missing, set them by hand (step 10 shows how) before exporting.

What the room contains:

| Objects                                                                                                                                                                    | Material | Bake               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------ |
| `StaticMatte` (walls, floor, furniture)                                                                                                                                    | `Matte`  | Atlas `BakedRoom`  |
| `ChairMesh`, `FloorPlantMesh`, `KeyCMesh`, `KeyControlLeftMesh`, `KeyVMesh`, `MugMesh`, `RadioMesh`, `ShelfPlantMesh`, `SucculentMesh`, `ToyBlock1Mesh` to `ToyBlock3Mesh` | `Matte`  | Atlas `BakedProps` |
| `StaticGlow` (lamp shade, power light), `ScreenMesh`, `LedScreenMesh`, `BackdropMesh`                                                                                      | `Glow`   | Not baked          |
| `CurtainMesh`                                                                                                                                                              | `Sheer`  | Not baked          |

Why two atlases: the room may have at most 4 materials, and `Glow` and `Sheer` stay, so two baked
materials is the limit.

## 4. Lightmap UVs

The contract puts the baked texture on `TEXCOORD_0`, which is the first UV map. The `Matte` objects
have no UV map today, so a new UV map becomes their only one.

1. Run this in the Text Editor. It splits `Matte` into `BakedRoom` (for `StaticMatte`) and
   `BakedProps` (for the props), and gives each of those objects an empty UV map named `Lightmap`:

   ```python
   import bpy

   matte = bpy.data.materials["Matte"]
   baked_room = matte.copy()
   baked_room.name = "BakedRoom"
   baked_props = matte.copy()
   baked_props.name = "BakedProps"

   for ob in bpy.data.objects:
       if ob.type != "MESH" or not any(s.material == matte for s in ob.material_slots):
           continue
       for slot in ob.material_slots:
           if slot.material == matte:
               slot.material = baked_room if ob.name == "StaticMatte" else baked_props
       mesh = ob.data
       if len(mesh.uv_layers) > 0:
           raise RuntimeError(f"{ob.name} already has a UV map; the lightmap must be the only one")
       uv = mesh.uv_layers.new(name="Lightmap")
       mesh.uv_layers.active = uv
       uv.active_render = True
   ```

2. Keep this helper in a second Text Editor tab. It selects every object that uses the given
   materials and makes one of them active:

   ```python
   import bpy

   NAMES = {"BakedRoom"}  # or {"BakedProps"}, or both

   for ob in bpy.context.view_layer.objects:
       ob.select_set(False)
   targets = [
       ob
       for ob in bpy.context.view_layer.objects
       if ob.type == "MESH" and any(s.material and s.material.name in NAMES for s in ob.material_slots)
   ]
   for ob in targets:
       ob.select_set(True)
   bpy.context.view_layer.objects.active = targets[0]
   ```

3. **Atlas `BakedRoom`** (2048 px). Run the helper with `NAMES = {"BakedRoom"}`. In the 3D
   Viewport press Tab (Edit Mode), A (select all), then UV › **Smart UV Project** with:
   - **Angle Limit** 66° (the default);
   - **Margin Method** Fraction, **Island Margin** 0.004 (about 8 px at 2048);
   - **Area Weight** 0, **Correct Aspect** on, **Scale to Bounds** off.

   Press Tab to leave Edit Mode.

4. **Atlas `BakedProps`** (1024 px). Run the helper with `NAMES = {"BakedProps"}`, then the same
   steps with all 12 props in Edit Mode at once (multi-object editing packs them into one
   layout), and **Island Margin** 0.008 (about 8 px at 1024).

5. Look at each layout in the UV Editor: islands must not overlap. The low-poly room gives many
   small islands; that is expected.

Alternative: UV › **Lightmap Pack** (**Selection** All Faces, **Share Texture Space** on, **New UV
Map** off, **Pack Quality** 12, **Margin** about 0.2; its margin is "a division of the UV", so
check the gaps in the UV Editor). It gives every face its own box, which wastes less space on
many small faces but puts a seam on every edge. Smart UV Project suits this room better.

## 5. Lights matching the realtime mood

The realtime room uses a warm sky/ground hemisphere light, a little ambient fill and a low warm
sun through the window (`src/room/lighting/RealtimeLighting.ts`). Recreate that in Cycles.

Know this first: the importer builds the unlit `Glow` material with a light-path trick, so `Glow`
objects (lamp shade, screen, LED board, backdrop) are visible to the camera only. During the bake
they neither emit nor block light. The lamp and the screen therefore need real lights, and the
backdrop behind the window lets the sun through.

1. **Sun and screen light.** Run this in the Text Editor. The sun takes the realtime sun's
   direction (glTF point `(x, y, z)` is Blender point `(x, -z, y)`):

   ```python
   import bpy
   from mathutils import Vector

   scene_objects = bpy.context.scene.collection.objects

   # Sun through the window: realtime position (-4, 5.5, 2.8) aimed at (1.4, 0, 1.6), in glTF axes.
   sun_data = bpy.data.lights.new("BakeSun", type="SUN")
   sun_data.color = (1.0, 0.761, 0.509)  # #FFE2BD
   sun_data.energy = 4.0  # W/m²; tune by eye
   sun_data.angle = 0.035  # radians (about 2°): slightly soft shadows
   sun = bpy.data.objects.new("BakeSun", sun_data)
   scene_objects.link(sun)
   start, end = Vector((-4.0, -2.8, 5.5)), Vector((1.4, -1.6, 0.0))
   sun.location = start
   sun.rotation_euler = (end - start).to_track_quat("-Z", "Y").to_euler()

   # Screen glow: an area light the size of the display, 2 cm in front of it.
   screen = bpy.data.objects["ScreenMesh"]
   world = screen.matrix_world
   center = world @ (sum((Vector(c) for c in screen.bound_box), Vector()) / 8)
   normal = (world.to_3x3() @ screen.data.polygons[0].normal).normalized()
   glow_data = bpy.data.lights.new("BakeScreen", type="AREA")
   glow_data.shape = "RECTANGLE"
   glow_data.size = bpy.data.objects["Screen"]["width"]
   glow_data.size_y = bpy.data.objects["Screen"]["height"]
   glow_data.color = (0.503, 0.468, 0.687)  # #BCB6D8, between the wallpaper's two colors
   glow_data.energy = 3.0  # W; tune by eye
   glow = bpy.data.objects.new("BakeScreen", glow_data)
   scene_objects.link(glow)
   glow.location = center + normal * 0.02
   glow.rotation_euler = normal.to_track_quat("-Z", "Y").to_euler()
   ```

   If the screen light ends up facing the wall, rotate `BakeScreen` 180° around its local X axis.

2. **World.** World Properties › Surface: **Color** hex `FFF6EA` (the hemisphere sky color; the
   color picker's Hex field takes sRGB hex), **Strength** 1.0. The room is open on two sides, so
   the world is most of the fill light. Raise it toward 1.5 to 2 if the room looks darker than
   the realtime one.
3. **Lamp.** Select `StaticGlow`, press Tab, hover the lamp shade and press L (select linked),
   then Shift+S › Cursor to Selected, and Tab back. Add › Light › Point (it lands on the cursor):
   **Color** hex `FFE6A8`, **Power** about 25 W, **Radius** 0.05 m.
4. **Curtain.** In the realtime room the curtain casts no shadow. To match, run
   `bpy.data.objects["CurtainMesh"].visible_shadow = False` in the Python Console (Object
   Properties › Visibility › Ray Visibility › Shadow).
5. **Preview.** Set the 3D Viewport to Rendered shading (Z › Rendered) and look at the room from
   about where the site's camera sits (`camera.position` in `src/room/assets/room.meta.json`, in
   glTF axes). Compare with `pnpm dev` and tune the strengths. With View Transform Standard and Exposure 0, the Diffuse
   bake will match this preview, minus reflections.

The lights stay in the `.blend` file. The exporter leaves them out (step 10).

## 6. Materials for the bake

`BakedRoom` and `BakedProps` are copies of `Matte`: Principled BSDF, roughness 1, metallic 0, and
a **Color Attribute** node (`COLOR_0`: palette color with fake ambient occlusion) feeding **Base
Color**. That wiring is the albedo the bake multiplies with the light, so leave it.

1. Check it: open each material in the Shader Editor and confirm a Color Attribute node feeds Base
   Color, directly or through a Mix node. If not, add one (Add › Input › Color Attribute) and connect its Color output to Base
   Color.
2. Add the bake targets: an Image Texture node with a new image in each material, not connected
   and active. Run in the Text Editor:

   ```python
   import bpy

   for name, size in (("BakedRoom", 2048), ("BakedProps", 1024)):
       material = bpy.data.materials[name]
       image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
       node = material.node_tree.nodes.new("ShaderNodeTexImage")
       node.name = "BakeTarget"
       node.image = image
       node.location = (-700, -300)
       material.node_tree.nodes.active = node
   ```

   Cycles bakes each object into the image of the active Image Texture node of its material. The
   images are 8-bit sRGB, which is what the site loads.

## 7. Cycles bake settings, then bake

1. Render Properties:
   - **Render Engine** Cycles, **Device** GPU Compute.
   - Sampling › Render › **Max Samples** 1024. The bake uses the render samples; raise to 2048 or
     4096 if the result is grainy.
   - Light Paths: the defaults are fine (Clamping › **Indirect Light** 10 trims fireflies).
2. Render Properties › **Bake**:
   - **Bake Type** Diffuse; **Influence**: **Direct**, **Indirect** and **Color** all on. That
     stores albedo times light. Combined would also bake reflections seen from the surface normal,
     which look wrong on an unlit material.
   - **Selected to Active** off.
   - Output: **Target** Image Textures, **Clear Image** on.
   - Margin: **Type** Extend, **Size** 16 px. The margin only fills empty pixels around islands,
     so it hides seams and keeps mipmaps clean.
3. Run the selection helper with `NAMES = {"BakedRoom", "BakedProps"}`, then click **Bake**.
   Each object lands in its own material's atlas.
4. Look at both images in the Image Editor (`BakedRoom`, `BakedProps`).

**Denoising (optional).** Cycles does not denoise bakes: the Bake panel has no denoise option up
to 5.2. Raising samples is the simplest fix. Otherwise, pass each image through the compositor's
**Denoise** node (an Image node feeding Denoise feeding a Viewer), then save the Viewer result.
The compositor's UI changed in Blender 5.0, so check in your Blender version.

## 8. Save the images and switch the materials to them

1. Image Editor › Image › Save As, for each image: **PNG**, **RGB**, **8** bits, to
   `//bake/BakedRoom.png` and `//bake/BakedProps.png` (next to the `.blend` file). Do not tick
   **Save as Render**.
2. Run in the Text Editor. It feeds each baked image into Base Color, removes the Color Attribute
   nodes, and deletes the color attributes from the baked meshes:

   ```python
   import bpy

   baked = {"BakedRoom", "BakedProps"}
   for name in baked:
       material = bpy.data.materials[name]
       nodes, links = material.node_tree.nodes, material.node_tree.links
       bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
       for link in list(bsdf.inputs["Base Color"].links):
           links.remove(link)
       links.new(nodes["BakeTarget"].outputs["Color"], bsdf.inputs["Base Color"])
       for node in [n for n in nodes if n.type == "VERTEX_COLOR"]:
           nodes.remove(node)

   for ob in bpy.data.objects:
       if ob.type == "MESH" and any(s.material and s.material.name in baked for s in ob.material_slots):
           colors = ob.data.color_attributes
           while len(colors) > 0:
               colors.remove(colors[0])
   ```

   Why remove the vertex colors: the runtime multiplies vertex colors into the map. The bake
   already contains them, so leaving `COLOR_0` on baked meshes would darken them twice.

3. Viewport shading Material Preview should now show the baked light on those objects.

## 9. Leave the glow and curtain objects alone

Do not bake `StaticGlow`, `ScreenMesh`, `LedScreenMesh`, `BackdropMesh` or `CurtainMesh`, and do
not edit the `Glow` or `Sheer` materials:

- the runtime paints the screen and the LED board through their 0..1 UVs, and animates the curtain
  with a shader;
- the lamp shade, the power light and the backdrop are unlit and colored by their vertex colors,
  which the baked runtime keeps;
- `Glow` must stay unlit (the exporter recognizes the importer's node setup and writes
  `KHR_materials_unlit`) and keep its Color Attribute node, or those objects export black or without `COLOR_0`.

Interactive props (the chair, plants, keycaps) still move at runtime; their baked light and the
shadows they cast on the room stay where they were baked. That is expected.

## 10. Export the GLB

1. Mark the scene as baked. In the Python Console:

   ```python
   bpy.context.scene["lighting"] = "baked"; bpy.context.scene["contract"] = 1
   ```

   (Or Scene Properties › Custom Properties: `lighting` as a String `baked`, `contract` as an
   Integer `1`.)

2. File › Export › glTF 2.0 (.glb/.gltf), to `assets-src/room/export/room-baked.glb`:
   - **Format** glTF Binary (.glb).
   - Include: **Limit to** nothing ticked; Data: **Custom Properties** on, **Cameras** off,
     **Punctual Lights** off.
   - Transform: **+Y Up** on.
   - Data › Mesh: **Apply Modifiers** on, **UVs** on, **Normals** off (the baked room renders
     unlit and the site's GLB has none). Vertex Colors: **Use Vertex Color** Material, **Export
     All Vertex Colors** off.
   - Data › Material: **Materials** Export, **Images** Automatic.
   - Compression (5.2: Draco Compression and Meshopt Compression): off. `pnpm room:optimize` does
     the compression.
   - Animation: off.

   The same export from the Python Console (parameter names checked for 4.2, 4.5 and 5.2):

   ```python
   bpy.ops.export_scene.gltf(filepath=bpy.path.abspath("//room-baked.glb"), export_format="GLB", export_extras=True, export_yup=True, export_apply=True, export_texcoords=True, export_normals=False, export_vertex_color="MATERIAL", export_all_vertex_colors=False, export_materials="EXPORT", export_image_format="AUTO", export_cameras=False, export_lights=False, export_animations=False, export_draco_mesh_compression_enable=False)
   ```

3. Save the `.blend` file.

## 11. Optimize, swap in and check

In the repository:

1. Inspect the export:

   ```sh
   pnpm exec gltf-transform inspect assets-src/room/export/room-baked.glb
   ```

   Check: 4 materials (`BakedRoom`, `BakedProps`, `Glow`, `Sheer`); 2 textures; the baked meshes
   list `POSITION` and `TEXCOORD_0` but no `COLOR_0`; `StaticGlow`, `Screen`, `LedScreen`,
   `Backdrop` and `Curtain` list `COLOR_0`; `extensionsUsed` includes `KHR_materials_unlit`.

2. Optimize it into place:

   ```sh
   pnpm room:optimize assets-src/room/export/room-baked.glb
   ```

   It checks the contract (names, behaviors, one `focusScreen`, `scene.extras`), joins static
   meshes, converts textures to WebP (at most 2048 px), compresses with meshopt, and writes
   `src/room/assets/room.glb` and `room.meta.json`. The printed meta must say
   `"lighting":"baked"`. It fails when a budget is exceeded.

3. Run the checks:

   ```sh
   pnpm check
   pnpm build && pnpm budget
   ```

   `pnpm check` includes `tests/unit/room-contract.test.ts`, which applies the baked rules of the
   contract to a file whose `scene.extras.lighting` is `"baked"`: a base color texture on
   `TEXCOORD_0` for every baked material, no `COLOR_0` on baked meshes, vertex colors kept on the
   `Glow` and `Sheer` meshes, at most 1.5 MB, plus the names, behaviors and scene budgets every
   room must meet. `pnpm budget` reads the lighting mode from `room.meta.json` and applies the
   1.5 MB limit to a baked GLB.

4. `pnpm dev` and look at the room from a few angles, then fly into the computer and back.
5. Commit `src/room/assets/room.glb` and `room.meta.json` together.

## 12. Rollback

The realtime room is generated, so going back is one command:

```sh
pnpm room:build
```

It rebuilds `src/room/assets/room.glb` and `room.meta.json` from the room manifest, byte for byte
as before. Uncommitted, `git restore src/room/assets/room.glb src/room/assets/room.meta.json` works
too.

**Changing the room later.** `pnpm room:build` always writes the realtime room, so after a
manifest change the bake has to be redone: export, import into a new `.blend` file, and repeat
from step 4. File › Append can bring the lights and world over from the old `.blend` file.

## Troubleshooting

| Symptom                                                                                   | Cause and fix                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Import fails: "Extension EXT_meshopt_compression is not available"                        | You imported `src/room/assets/room.glb`. Before 5.2, Blender cannot read it. Import `assets-src/room/export/room-for-blender.glb`.                                                                 |
| The scene has no `lighting` or `contract` property                                        | **Import Scene Extras** was off (4.5 and later). Set them as in step 10.                                                                                                                           |
| The bake is black                                                                         | The Image Texture node is not the active node of the material, the Influence options are off, or no light reaches the room (lights hidden, World strength 0).                                      |
| Dark lines along UV seams                                                                 | Islands overlap or sit too close. Raise **Island Margin**, unwrap again, and keep the bake Margin at 16 px.                                                                                        |
| Grainy or blotchy light                                                                   | Raise **Max Samples**, or denoise in the compositor (step 7).                                                                                                                                      |
| Corners much darker than the realtime room                                                | The vertex colors already hold a fake ambient occlusion, and Cycles adds real occlusion on top. Raise the World strength.                                                                          |
| Colors differ between Blender and the browser                                             | Use View Transform Standard and Exposure 0, save 8-bit PNG without **Save as Render**, and keep the images sRGB.                                                                                   |
| Baked surfaces too dark in the browser                                                    | `COLOR_0` is still on baked meshes, so the runtime multiplies the colors twice. Run the step 8 script, keep **Export All Vertex Colors** off, and check with `gltf-transform inspect`.             |
| The screen, LED board or lamp is black in the browser                                     | The `Glow` material was edited and lost its unlit setup or its Color Attribute node. Undo the edit, or append `Glow` from a fresh import of `room-for-blender.glb` and assign it to those objects. |
| `room:optimize`: "scene.extras.lighting must be..." or "Expected exactly one focusScreen" | **Custom Properties** was off in the exporter, or the scene properties are missing.                                                                                                                |
| `room:optimize`: "Node name ... is used 2 times", or names with `.001`                    | A duplicated object. Rename it in the Outliner; names are PascalCase and unique.                                                                                                                   |
| `room:optimize`: "over budget: materials 5 > 4"                                           | An extra material is in use: `Matte` left on an object, or a new one. Check the material list in `gltf-transform inspect`.                                                                         |
| `room:optimize`: "over budget: bytes"                                                     | Make `BakedProps` 512 px or `BakedRoom` smaller, re-bake, or check for unused images exported with the file.                                                                                       |
| The browser still shows the realtime look                                                 | `room.meta.json` says `realtime`: the `lighting` scene property was not exported. Fix it and export again.                                                                                         |
