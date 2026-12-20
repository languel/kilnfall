// Reuse capture's fit and copy the guides into editor-owned buffers. The editor has an opaque scene,
// so use depth for an underlay and draw overlays last, without writing depth.
export function editorReference(T) {
  let copy, source, layer;
  function dispose() {
    copy?.removeFromParent();
    copy?.traverse((o) => {
      o.material.dispose();
      o.geometry.dispose();
    });
    copy = source = null;
  }
  function update(actor, ref) {
    if (!actor || !ref?.plane.material.map) {
      if (copy) dispose();
      return;
    }
    if (
      source !== ref.plane ||
      layer !== ref.layer ||
      copy.material.map !== ref.plane.material.map
    ) {
      dispose();
      source = ref.plane;
      layer = ref.layer;
      copy = source.clone();
      copy.traverse((o) => {
        // WebGL checks typed arrays against the current window's constructors.
        if (o === copy) o.geometry = new T.PlaneGeometry();
        else {
          const size = o.geometry.attributes.position.array.length;
          o.geometry = new T.BufferGeometry();
          o.geometry.setAttribute(
            "position",
            new T.BufferAttribute(new Float32Array(size), 3),
          );
          o.geometry.setDrawRange(0, 0);
        }
        o.userData.runtimeOnly = true;
        o.raycast = () => {};
        o.material = o.material.clone();
        o.material.blending = T.NormalBlending;
        o.material.depthTest = layer === "under";
        o.renderOrder = (layer === "under" ? -100 : 100) + (o === copy ? 0 : 1);
      });
    }
    if (copy.parent !== actor) actor.add(copy);
    copy.position.copy(source.position);
    if (layer === "under") copy.position.z -= 1;
    copy.scale.copy(source.scale);
    copy.material.opacity = source.material.opacity;
    copy.children.forEach((child, i) => {
      const guide = source.children[i];
      child.visible = guide.visible;
      if (!child.visible) return;
      const dest = child.geometry.attributes.position;
      dest.array.set(guide.geometry.attributes.position.array);
      dest.needsUpdate = true;
      child.geometry.setDrawRange(0, guide.geometry.drawRange.count);
    });
  }
  return { update, dispose };
}
