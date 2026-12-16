import {
  Cancel01Icon,
  HashtagIcon,
  LeftToRightListBulletIcon,
  PlusSignIcon,
  TextFontIcon,
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Hint } from "@lunarscribe/components/hint/hint";
import { Badge } from "@lunarscribe/components/ui/badge";
import { Button } from "@lunarscribe/components/ui/button";
import { Checkbox } from "@lunarscribe/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@lunarscribe/components/ui/dropdown-menu";
import { Input } from "@lunarscribe/components/ui/input";
import { Textarea } from "@lunarscribe/components/ui/textarea";
import { cn } from "@lunarscribe/utils/cn";
import { useState } from "react";

import {
  createPropertyEntry,
  type FrontmatterEntry,
  type FrontmatterValue,
  isCheckboxValue,
  isListValue,
  isNumberValue,
  isTextValue,
} from "./frontmatter";

type RawEntry = Extract<FrontmatterEntry, { kind: "raw" }>;

/**
 * Frontmatter shown above the markdown editor, one row per key and value pair.
 * The panel is state-agnostic: it receives the active buffer's entries and
 * reports every edit, and the caller joins the serialized block back onto the
 * body.
 */
export function FrontmatterPanel({
  entries,
  onChange,
}: {
  entries: FrontmatterEntry[];
  onChange: (entries: FrontmatterEntry[]) => void;
}) {
  const addProperty = () => onChange([...entries, createPropertyEntry()]);

  // With no entries, the header stays out of the way until the pointer or focus reaches it.
  const isEmpty = entries.length === 0;

  return (
    <section className="flex flex-col gap-2 pb-6">
      <div
        className={cn(
          "flex items-center gap-1 transition-opacity duration-150",
          isEmpty &&
            "opacity-0 focus-within:opacity-100 hover:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        <div className="text-muted-foreground font-ui text-xs font-medium select-none">
          Frontmatter
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Add frontmatter"
          onClick={addProperty}
        >
          <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
        </Button>
      </div>
      {entries.map((entry, index) => (
        <FrontmatterRow
          key={entry.id}
          entry={entry}
          isKeyTaken={(key) => isKeyTakenBy(entries, index, key)}
          onChange={(next) =>
            onChange(
              entries.map((other, otherIndex) =>
                otherIndex === index ? next : other,
              ),
            )
          }
          onRemove={() =>
            onChange(entries.filter((_, otherIndex) => otherIndex !== index))
          }
        />
      ))}
    </section>
  );
}

function isKeyTakenBy(
  entries: FrontmatterEntry[],
  index: number,
  key: string,
): boolean {
  return entries.some(
    (entry, otherIndex) =>
      otherIndex !== index && entry.kind === "property" && entry.key === key,
  );
}

function FrontmatterRow({
  entry,
  isKeyTaken,
  onChange,
  onRemove,
}: {
  entry: FrontmatterEntry;
  isKeyTaken: (key: string) => boolean;
  onChange: (entry: FrontmatterEntry) => void;
  onRemove: () => void;
}) {
  if (entry.kind === "raw") {
    return <RawRow entry={entry} onRemove={onRemove} />;
  }

  const rename = (key: string) => {
    // A repeated key would make the markdown ambiguous and drop a row.
    if (key !== "" && isKeyTaken(key)) {
      return;
    }

    onChange({ ...entry, key });
  };

  const setValue = (value: FrontmatterValue) => onChange({ ...entry, value });

  return (
    <div className="flex items-center gap-2">
      <Input
        aria-label="Frontmatter key name"
        placeholder="Name"
        className="w-36 shrink-0"
        value={entry.key}
        onChange={(event) => rename(event.target.value)}
      />
      <PropertyValue value={entry.value} onChange={setValue} />
      <PropertyTypeMenu value={entry.value} onChange={setValue} />
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${entry.key || "frontmatter row"}`}
        onClick={onRemove}
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
      </Button>
    </div>
  );
}

/** Raw entries hold YAML the panel cannot edit, such as nested mappings. */
function RawRow({
  entry,
  onRemove,
}: {
  entry: RawEntry;
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <div
        title="This frontmatter is kept as written"
        className="border-input text-muted-foreground font-ui min-h-8 flex-1 rounded-lg border px-2.5 py-1 text-sm whitespace-pre-wrap"
      >
        {entry.text}
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Remove frontmatter text"
        onClick={onRemove}
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
      </Button>
    </div>
  );
}

function PropertyValue({
  value,
  onChange,
}: {
  value: FrontmatterValue;
  onChange: (value: FrontmatterValue) => void;
}) {
  if (isListValue(value)) {
    return <ListValue items={value} onChange={onChange} />;
  }

  if (isCheckboxValue(value)) {
    return (
      <div className="flex flex-1 items-center">
        <Checkbox
          checked={value}
          onCheckedChange={(checked) => onChange(checked)}
        />
      </div>
    );
  }

  if (isNumberValue(value)) {
    return (
      <Input
        type="number"
        aria-label="Frontmatter value"
        className="flex-1"
        value={value}
        onChange={(event) => onChange(readNumber(event.target.value, value))}
      />
    );
  }

  if (isTextValue(value) && value.includes("\n")) {
    return (
      <Textarea
        aria-label="Frontmatter value"
        className="min-h-8 flex-1 resize-none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <Input
      aria-label="Frontmatter value"
      placeholder="Value"
      className="flex-1"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function readNumber(
  text: string,
  fallback: FrontmatterValue,
): FrontmatterValue {
  if (text === "") {
    return null;
  }

  const parsed = Number(text);

  return Number.isFinite(parsed) ? parsed : fallback;
}

function ListValue({
  items,
  onChange,
}: {
  items: string[];
  onChange: (items: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = (text: string) => {
    const value = text.trim();

    if (value !== "" && !items.includes(value)) {
      onChange([...items, value]);
    }
  };

  const commit = () => {
    add(draft);
    setDraft("");
  };

  return (
    <div className="flex flex-1 flex-wrap items-center gap-1.5">
      {items.map((item, index) => (
        <Badge key={item} variant="secondary">
          {item}
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-4"
            aria-label={`Remove ${item}`}
            onClick={() =>
              onChange(items.filter((_, itemIndex) => itemIndex !== index))
            }
          >
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
          </Button>
        </Badge>
      ))}
      <Input
        aria-label="Add list item"
        placeholder="Add item"
        density="compact"
        className="h-6 min-w-24 flex-1"
        value={draft}
        onChange={(event) => {
          const text = event.target.value;

          if (text.endsWith(",")) {
            add(text.slice(0, -1));
            setDraft("");

            return;
          }

          setDraft(text);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
      />
    </div>
  );
}

const PROPERTY_TYPES: {
  label: string;
  icon: IconSvgElement;
  applies: (value: FrontmatterValue) => boolean;
  convert: (value: FrontmatterValue) => FrontmatterValue;
}[] = [
  { label: "Text", icon: TextFontIcon, applies: isTextValue, convert: toText },
  {
    label: "List",
    icon: LeftToRightListBulletIcon,
    applies: isListValue,
    convert: toList,
  },
  {
    label: "Number",
    icon: HashtagIcon,
    applies: isNumberValue,
    convert: toNumber,
  },
  {
    label: "Checkbox",
    icon: Tick02Icon,
    applies: isCheckboxValue,
    convert: toCheckbox,
  },
];

function PropertyTypeMenu({
  value,
  onChange,
}: {
  value: FrontmatterValue;
  onChange: (value: FrontmatterValue) => void;
}) {
  const current = PROPERTY_TYPES.find((type) => type.applies(value));
  const label = `Value type: ${current?.label ?? "Text"}`;

  return (
    <DropdownMenu>
      <Hint label={label}>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-xs" aria-label={label} />}
        >
          <HugeiconsIcon icon={current?.icon ?? TextFontIcon} strokeWidth={2} />
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent>
        {PROPERTY_TYPES.map((type) => (
          <DropdownMenuItem
            key={type.label}
            onClick={() => onChange(type.convert(value))}
          >
            <HugeiconsIcon icon={type.icon} strokeWidth={2} />
            {type.label}
            {type.applies(value) ? (
              <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} />
            ) : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function toText(value: FrontmatterValue): FrontmatterValue {
  if (value === null) {
    return "";
  }

  if (isListValue(value)) {
    return value.join(", ");
  }

  return String(value);
}

function toList(value: FrontmatterValue): FrontmatterValue {
  if (value === null) {
    return [];
  }

  if (isListValue(value)) {
    return value;
  }

  return [String(value)];
}

function toNumber(value: FrontmatterValue): FrontmatterValue {
  if (value === null) {
    return 0;
  }

  if (isListValue(value)) {
    return value;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : value;
}

function toCheckbox(value: FrontmatterValue): FrontmatterValue {
  if (isCheckboxValue(value) || isListValue(value)) {
    return value;
  }

  if (value === null) {
    return false;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  return value;
}
