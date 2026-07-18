function createInventory({ root, definitions }) {
  const counts = new Map(definitions.map(({ type }) => [type, 0]));
  const slots = [];
  let selectedIndex = 0;

  definitions.forEach((definition, index) => {
    const slot = document.createElement("button");
    slot.type = "button";
    slot.className = "hotbar-slot";
    slot.dataset.hotbarSlot = String(definition.type);
    slot.setAttribute("aria-label", `${index + 1}: ${definition.label}`);

    const key = document.createElement("span");
    key.className = "hotbar-key";
    key.textContent = String(index + 1);

    const swatch = document.createElement("span");
    swatch.className = "hotbar-swatch";
    swatch.style.backgroundImage = `url("${definition.textureUrl}")`;

    const label = document.createElement("span");
    label.className = "hotbar-label";
    label.textContent = definition.label;

    const count = document.createElement("span");
    count.className = "hotbar-count";

    swatch.append(key);
    slot.append(label, swatch, count);
    slot.addEventListener("click", (event) => {
      event.stopPropagation();
      selectIndex(index);
    });
    root.append(slot);
    slots.push({ definition, slot, count });
  });

  function render() {
    slots.forEach(({ definition, slot, count }, index) => {
      const isSelected = index === selectedIndex;
      slot.classList.toggle("is-selected", isSelected);
      slot.setAttribute("aria-pressed", String(isSelected));
      count.textContent = `×${counts.get(definition.type) ?? 0}`;
    });
  }

  function selectIndex(index) {
    if (index < 0 || index >= definitions.length) return;
    selectedIndex = index;
    render();
  }

  function selectRelative(direction) {
    if (direction === 0) return;
    const nextIndex = (
      selectedIndex + Math.sign(direction) + definitions.length
    ) % definitions.length;
    selectIndex(nextIndex);
  }

  function add(type, amount = 1) {
    if (!counts.has(type) || amount <= 0) return false;
    counts.set(type, counts.get(type) + amount);
    render();
    return true;
  }

  function consume(type, amount = 1) {
    const current = counts.get(type) ?? 0;
    if (amount <= 0 || current < amount) return false;
    counts.set(type, current - amount);
    render();
    return true;
  }

  function count(type) {
    return counts.get(type) ?? 0;
  }

  function getSelectedType() {
    return definitions[selectedIndex].type;
  }

  render();
  return {
    add,
    consume,
    count,
    getSelectedType,
    selectIndex,
    selectRelative,
  };
}

export { createInventory };
