import type { Path, PathEditor } from "../../vendor/three-path-editor/editor.js";
import type { RouteObjectOption, RouteObjects, RoutePicker } from "../config";

const NONE = "";

/**
 * The Scene tab's "Route object" block: pickers writing the chosen option's metadata into the
 * selected route (the object, then the project's further pickers such as an animation), and
 * "New route", which creates a route in view already carrying an object. The game reads the same
 * metadata, so a switch shows up as soon as the placements store syncs.
 */
export function buildRouteObjectPicker(
    editor: PathEditor,
    config: RouteObjects,
    nextId: (base: string) => string,
): HTMLElement {
    const root = document.createElement("div");
    root.className = "kit-route-object";

    const title = document.createElement("div");
    title.className = "kit-group-title";
    title.textContent = "Route object";

    const name = document.createElement("div");
    name.className = "kit-route-name";

    const selectedRoute = (): Path | null => {
        const id = editor.selection.pathId;
        const path = id ? editor.getPath(id) : undefined;
        return path && !path.isMarker ? path : null;
    };

    const pickers: RoutePicker[] = [
        { label: "Object", options: config.options, noneLabel: "— none —" },
        ...(config.pickers ?? []),
    ];
    const rows = pickers.map((picker) => pickerRow(picker, selectedRoute));

    const create = document.createElement("div");
    create.className = "kit-row";
    const newObject = optionSelect(config.options, null);
    const newButton = document.createElement("button");
    newButton.type = "button";
    newButton.className = "kit-btn";
    newButton.textContent = "+ New route";
    create.append(newObject, newButton);

    root.append(title, name, ...rows.map((row) => row.element), create);

    const refresh = () => {
        const path = selectedRoute();
        name.textContent = path ? path.id : "Select a route";
        for (const row of rows) row.refresh(path);
    };

    newButton.addEventListener("click", () => {
        const option = config.options[Number(newObject.value)];
        if (!option) return;
        editor.createPathInView({
            id: nextId(config.newRouteId ?? "route"),
            metadata: { ...config.newRouteMetadata, ...option.metadata },
            select: true,
        });
    });

    editor.on("select", refresh);
    editor.on("pathadded", refresh);
    editor.on("pathremoved", refresh);
    editor.on("import", refresh);
    editor.on("change", ({ path }: { path: Path }) => {
        if (path.id === editor.selection.pathId) refresh();
    });
    refresh();
    return root;
}

function pickerRow(picker: RoutePicker, selectedRoute: () => Path | null) {
    const element = document.createElement("div");
    element.className = "kit-row";
    const label = document.createElement("span");
    label.className = "kit-route-label";
    label.textContent = picker.label;
    const select = optionSelect(picker.options, picker.noneLabel ?? "— default —");
    element.append(label, select);

    const keys = new Set<string>();
    for (const option of picker.options) for (const key of Object.keys(option.metadata)) keys.add(key);

    select.addEventListener("change", () => {
        const path = selectedRoute();
        if (!path) return;
        const metadata = { ...(path.metadata as Record<string, unknown>) };
        for (const key of keys) delete metadata[key];
        const option = select.value === NONE ? null : picker.options[Number(select.value)];
        if (option) Object.assign(metadata, option.metadata);
        path.setMetadata(metadata);
    });

    const refresh = (path: Path | null) => {
        const metadata = path ? (path.metadata as Record<string, unknown>) : null;
        element.hidden = !!metadata && !!picker.appliesTo && !picker.appliesTo(metadata);
        select.disabled = !metadata;
        const index = metadata ? matchingOption(picker.options, metadata) : -1;
        select.value = index < 0 ? NONE : String(index);
    };
    return { element, refresh };
}

function optionSelect(options: readonly RouteObjectOption[], noneLabel: string | null): HTMLSelectElement {
    const select = document.createElement("select");
    if (noneLabel !== null) select.appendChild(new Option(noneLabel, NONE));
    const groups = new Map<string, HTMLOptGroupElement>();
    options.forEach((option, index) => {
        const item = new Option(option.label, String(index));
        if (!option.group) {
            select.appendChild(item);
            return;
        }
        let group = groups.get(option.group);
        if (!group) {
            group = document.createElement("optgroup");
            group.label = option.group;
            groups.set(option.group, group);
            select.appendChild(group);
        }
        group.appendChild(item);
    });
    return select;
}

function matchingOption(options: readonly RouteObjectOption[], metadata: Record<string, unknown>): number {
    return options.findIndex((option) =>
        Object.entries(option.metadata).every(([key, value]) => metadata[key] === value),
    );
}
