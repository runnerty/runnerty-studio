/** /_kit: every component of the kit in its states (development and mock only; not routed in production). */
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Bookmark,
  ChevronDown,
  Download,
  FileJson,
  Inbox,
  Play,
  Plus,
  Save,
  Settings2,
  Sparkles,
  Trash2
} from 'lucide-react';
import {
  Badge,
  Breadcrumbs,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  Checkbox,
  Chip,
  CodeEditor,
  Dialog,
  DotGrid,
  DotMatrix,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  KeyValue,
  Kbd,
  KpiCard,
  SectionLabel,
  SegmentedBar,
  SegmentedControl,
  Select,
  Skeleton,
  SkeletonText,
  StatTile,
  StatusDot,
  Switch,
  TBody,
  THead,
  Table,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Td,
  Textarea,
  Th,
  ToggleGrid,
  Tooltip,
  Tr,
  toast
} from '../../ui/index.ts';
import type { DotStatus, EditorMarker } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';

function Section({ title, children, description }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader title={title} description={description} />
      <CardBody className="flex flex-col gap-4">{children}</CardBody>
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <SectionLabel className="mb-0">{label}</SectionLabel>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

const sample = `{
  "id": "ORDERS_PIPELINE",
  "queue": "shop_db",
  "triggers": [{ "id": "schedule_default", "schedule_interval": { "rule": "*/10 * * * *" } }],
  "processes": [{ "id": "GET_PENDING", "exec": { "id": "mysql_shop" } }]
}
`;

export default function KitPage() {
  const [segment, setSegment] = useState('blended');
  const [metric, setMetric] = useState('chains');
  const [multi, setMulti] = useState<string[]>(['error', 'warning']);
  const [chips, setChips] = useState<Record<string, boolean>>({ a: true, b: false, c: true });
  const [select, setSelect] = useState<string | undefined>('schedule');
  const [dialog, setDialog] = useState(false);
  const [code, setCode] = useState(sample);
  const [sw, setSw] = useState(true);
  const markers = useMemo<EditorMarker[]>(() => {
    const at = code.indexOf('"shop_db"');
    return at >= 0
      ? [{ from: at, to: at + 9, severity: 'warning', message: 'queue-limit: the queue runs one chain at a time.' }]
      : [];
  }, [code]);
  const statuses: DotStatus[] = [
    'running',
    'retrying',
    'queued',
    'waiting',
    'end',
    'error',
    'warning',
    'info',
    'ignored',
    'skipped',
    'stopped',
    'unknown',
    'dirty',
    'accent'
  ];

  return (
    <Page>
      <PageHeader
        title="Component kit"
        description="Every component of the Studio in its states. Only in development builds."
        toolbar={
          <>
            <Button icon={<Bookmark />} trailing={<ChevronDown />}>
              Saved
            </Button>
            <Button icon={<Download />}>Export</Button>
            <Button icon={<Save />}>Save view</Button>
          </>
        }
        actions={
          <>
            <Button icon={<Sparkles />}>Secondary</Button>
            <Button variant="primary" icon={<Play />}>
              Primary action
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-4">
        <KpiCard
          title="Scheduled"
          marker="accent"
          badge={<Badge>Highest</Badge>}
          label="Chains, by trigger"
          value="12"
          bar={{ label: 'Share of chains', value: '69%', parts: [{ value: 69, tone: 'accent' }], total: 100 }}
          tiles={[
            { label: 'Cron', value: 8 },
            { label: 'Webhook', value: 3 },
            { label: 'Manual', value: 1 }
          ]}
        />
        <KpiCard
          title="Problems"
          marker="cyan"
          label="Diagnostics"
          value="14"
          bar={{
            label: 'Errors · warnings · info',
            value: '2 · 9 · 3',
            parts: [
              { value: 2, tone: 'error' },
              { value: 9, tone: 'warning' },
              { value: 3, tone: 'info' }
            ]
          }}
          tiles={[
            { label: 'Errors', value: 2, tone: 'error' },
            { label: 'Warnings', value: 9, tone: 'warning' },
            { label: 'Info', value: 3, tone: 'info' }
          ]}
        />
        <KpiCard
          title="Empty bar"
          marker="white"
          label="Nothing yet"
          value="0"
          unit="runs"
          bar={{ label: 'Share', value: '0%', parts: [] }}
        />
        <Card className="flex flex-col gap-3 p-4">
          <SectionLabel className="mb-0">Stat tiles</SectionLabel>
          <div className="grid grid-cols-2 gap-1.5">
            <StatTile label="Videos" value="8" />
            <StatTile label="Average" value="27.4K" tone="accent" />
            <StatTile label="Median" value="24.7K" hint="per chain" />
            <StatTile label="Rate" value="1.57%" tone="cyan" />
          </div>
          <SegmentedBar parts={[{ value: 14, tone: 'cyan' }]} total={100} />
          <SegmentedBar parts={[{ value: 16, tone: 'white' }]} total={100} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="flex flex-col gap-5 p-4">
          <h2 className="text-[13px] font-semibold">Builder panel</h2>
          <div>
            <SectionLabel>Compare by</SectionLabel>
            <Select
              label="Compare by"
              value={select}
              onValueChange={setSelect}
              options={[
                { value: 'schedule', label: 'Trigger kind', hint: '3' },
                { value: 'queue', label: 'Queue' },
                { value: 'executor', label: 'Executor' },
                { value: 'disabled', label: 'Disabled option', disabled: true }
              ]}
              className="w-full"
            />
          </div>
          <div className="border-t border-line pt-4">
            <SectionLabel>Chips</SectionLabel>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries({ a: 'ORDERS_PIPELINE', b: 'STOCK_ALERTS', c: 'CUSTOMER_SEGMENTS' }).map(
                ([k, label], i) => (
                  <Chip
                    key={k}
                    selected={chips[k]}
                    onSelectedChange={on => setChips(s => ({ ...s, [k]: on }))}
                    count={[6, 4, 3][i]}
                  >
                    {label}
                  </Chip>
                )
              )}
              <Chip count={2}>Static chip</Chip>
            </div>
          </div>
          <div className="border-t border-line pt-4">
            <SectionLabel>Segmented control</SectionLabel>
            <SegmentedControl
              fill
              label="Distribution"
              value={segment}
              onValueChange={setSegment}
              options={[
                { value: 'organic', label: 'Organic' },
                { value: 'paid', label: 'Paid' },
                { value: 'blended', label: 'Blended' }
              ]}
            />
            <div className="mt-2">
              <SegmentedControl
                size="sm"
                label="Small"
                value={segment}
                onValueChange={setSegment}
                options={[
                  { value: 'organic', label: 'Organic' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'blended', label: 'Blended' }
                ]}
              />
            </div>
          </div>
          <div className="border-t border-line pt-4">
            <SectionLabel>Toggle grid (single)</SectionLabel>
            <ToggleGrid
              type="single"
              label="Metric"
              value={metric}
              onValueChange={setMetric}
              options={[
                { value: 'chains', label: 'Chains' },
                { value: 'processes', label: 'Processes' },
                { value: 'runs', label: 'Runs' },
                { value: 'errors', label: 'Errors' },
                { value: 'queues', label: 'Queues' },
                { value: 'off', label: 'Disabled', disabled: true }
              ]}
            />
            <SectionLabel className="mt-3">Toggle grid (multiple, with hints)</SectionLabel>
            <ToggleGrid
              type="multiple"
              label="Levels"
              columns={3}
              value={multi}
              onValueChange={setMulti}
              options={[
                { value: 'error', label: 'Error', hint: 2 },
                { value: 'warning', label: 'Warning', hint: 9 },
                { value: 'info', label: 'Info', hint: 3 }
              ]}
            />
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
            <Card>
              <CardHeader
                title="Dot matrix"
                description="Bars as stacks of squares."
                actions={<Badge>Blended</Badge>}
              />
              <CardBody>
                <DotMatrix
                  label="Example"
                  data={[
                    { label: 'Demonstration', value: 219, tone: 'accent' },
                    { label: 'Problem-based', value: 46, tone: 'cyan' },
                    { label: 'Testimonial', value: 52, tone: 'white' }
                  ]}
                  rows={20}
                  cols={8}
                />
              </CardBody>
            </Card>
            <Card>
              <CardHeader
                title="Dot grid"
                description="Hollow = not covered by the data."
                actions={<Badge>24 h</Badge>}
              />
              <CardBody>
                <DotGrid
                  label="Example grid"
                  rowLabels={['Thu 11', 'Fri 12', 'Sat 13', 'Sun 14']}
                  columns={Array.from({ length: 24 }, (_, h) => ({
                    label: h % 6 === 0 ? String(h).padStart(2, '0') : '',
                    cells: [h < 9 ? null : h % 3 ? 0 : 6, h % 4 === 0 ? 3 : 0, h === 7 ? 1 : 0, h > 20 ? null : 0]
                  }))}
                />
              </CardBody>
            </Card>
          </div>
          <Section title="Buttons">
            <Row label="Variants">
              <Button>Ghost</Button>
              <Button variant="primary">Primary</Button>
              <Button variant="danger" icon={<Trash2 />}>
                Danger
              </Button>
              <Button variant="subtle">Subtle</Button>
              <Button loading>Loading</Button>
              <Button disabled>Disabled</Button>
            </Row>
            <Row label="Sizes and icons">
              <Button size="sm" icon={<Plus />}>
                Small
              </Button>
              <Button icon={<Plus />}>Medium</Button>
              <Button size="lg" icon={<Plus />}>
                Large
              </Button>
              <IconButton label="Settings" icon={<Settings2 />} />
              <IconButton label="Settings" icon={<Settings2 />} variant="ghost" />
              <IconButton label="Small" icon={<Settings2 />} size="sm" />
              <Tooltip content="Save every changed file" keys="mod+s">
                <Button icon={<Save />}>With tooltip</Button>
              </Tooltip>
            </Row>
          </Section>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Section title="Badges and states">
          <Row label="Badges">
            <Badge>Neutral</Badge>
            <Badge tone="accent">Accent</Badge>
            <Badge tone="success">Success</Badge>
            <Badge tone="warning">Warning</Badge>
            <Badge tone="error">Error</Badge>
            <Badge tone="info">Info</Badge>
            <Badge tone="outline">Outline</Badge>
            <Badge mono>shop_db</Badge>
          </Row>
          <Row label="Status dots">
            {statuses.map(s => (
              <span key={s} className="flex items-center gap-1.5 text-2xs text-fg-2">
                <StatusDot status={s} label={null} />
                {s}
              </span>
            ))}
          </Row>
          <Row label="Keys">
            <Kbd keys="mod+s" />
            <Kbd keys="mod+shift+z" />
            <Kbd keys="mod+k" />
            <Kbd>esc</Kbd>
          </Row>
        </Section>
        <Section title="Fields">
          <Field label="Chain id" hint="Upper case, no spaces.">
            {ids => <Input id={ids.id} aria-describedby={ids.describedBy} placeholder="ORDERS_PIPELINE" mono />}
          </Field>
          <Field label="Rule" error="Five fields are needed.">
            {ids => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid}
                defaultValue="*/10 * *"
                mono
              />
            )}
          </Field>
          <Field label="Description">{ids => <Textarea id={ids.id} placeholder="What the chain does" />}</Field>
          <div className="flex items-center gap-5">
            <Switch checked={sw} onCheckedChange={setSw} label="Durable" />
            <Checkbox defaultChecked label="Checked" />
            <Checkbox checked="indeterminate" label="Mixed" />
            <Checkbox label="Off" />
          </div>
        </Section>
        <Section title="Menus, dialogs, toasts">
          <Row label="Dropdown menu">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button trailing={<ChevronDown />}>Actions</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Chain</DropdownMenuLabel>
                <DropdownMenuItem icon={<FileJson />} keys="mod+j">
                  Open JSON
                </DropdownMenuItem>
                <DropdownMenuItem icon={<Play />}>Run chain</DropdownMenuItem>
                <DropdownMenuItem disabled>Disabled item</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem icon={<Trash2 />} tone="danger">
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button onClick={() => setDialog(true)}>Open dialog</Button>
          </Row>
          <Row label="Toasts">
            <Button
              size="sm"
              onClick={() =>
                toast({
                  title: 'orders-pipeline.json reloaded from disk',
                  description: 'It changed outside the Studio.'
                })
              }
            >
              Neutral
            </Button>
            <Button size="sm" onClick={() => toast({ title: 'Saved 2 files', tone: 'success' })}>
              Success
            </Button>
            <Button size="sm" onClick={() => toast({ title: 'Resolve the conflict first', tone: 'warning' })}>
              Warning
            </Button>
            <Button
              size="sm"
              onClick={() => toast({ title: 'Save failed', description: 'Every file was restored.', tone: 'error' })}
            >
              Error
            </Button>
          </Row>
          <Row label="Breadcrumbs">
            <Breadcrumbs
              items={[{ label: 'demo', href: '/' }, { label: 'Chains', href: '/chains' }, { label: 'ORDERS_PIPELINE' }]}
            />
          </Row>
          <Dialog
            open={dialog}
            onOpenChange={setDialog}
            title="Delete process SAVE?"
            description="It is referenced by ALERT. The reference is removed too."
            footer={
              <>
                <Button onClick={() => setDialog(false)}>Cancel</Button>
                <Button variant="danger" onClick={() => setDialog(false)}>
                  Delete
                </Button>
              </>
            }
          >
            <KeyValue
              items={[
                { key: 'file', label: 'File', value: 'chains/orders-pipeline.json', mono: true },
                { key: 'refs', label: 'References', value: 'ALERT (depends_process)' }
              ]}
            />
          </Dialog>
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader title="Tabs" />
          <CardBody className="flex flex-col gap-4">
            <Tabs defaultValue="problems">
              <TabsList>
                <TabsTrigger value="problems" count={3}>
                  Problems
                </TabsTrigger>
                <TabsTrigger value="run">Run</TabsTrigger>
                <TabsTrigger value="next">Next runs</TabsTrigger>
              </TabsList>
              <TabsContent value="problems" className="pt-3 text-xs text-fg-2">
                Pill tabs.
              </TabsContent>
              <TabsContent value="run" className="pt-3 text-xs text-fg-2">
                Run tab.
              </TabsContent>
              <TabsContent value="next" className="pt-3 text-xs text-fg-2">
                Next runs tab.
              </TabsContent>
            </Tabs>
            <Tabs defaultValue="general">
              <TabsList variant="line">
                <TabsTrigger value="general">General</TabsTrigger>
                <TabsTrigger value="exec">Exec</TabsTrigger>
                <TabsTrigger value="flow">Flow</TabsTrigger>
                <TabsTrigger value="json" disabled>
                  JSON
                </TabsTrigger>
              </TabsList>
              <TabsContent value="general" className="pt-3 text-xs text-fg-2">
                Line tabs (the inspector).
              </TabsContent>
            </Tabs>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Loading and empty" />
          <CardBody className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8" />
              <SkeletonText lines={4} />
            </div>
            <div className="rounded-control border border-dashed border-line-strong">
              <EmptyState
                compact
                icon={<Inbox />}
                title="No runs yet"
                description="Run a chain to follow it here."
                actions={<Button size="sm">Choose a chain</Button>}
              />
            </div>
          </CardBody>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card>
          <CardHeader title="Table" description="Dense rows, hairline separators." />
          <Table>
            <THead>
              <tr>
                <Th>Chain</Th>
                <Th>Starts</Th>
                <Th align="right">Processes</Th>
              </tr>
            </THead>
            <TBody>
              {[
                ['ORDERS_PIPELINE', 'schedule */10 * * * *', 4],
                ['CUSTOMER_SEGMENTS', 'schedule 0 7 * * 1-5', 4],
                ['WEBHOOK_NEW_ORDER', 'server POST webhooks/orders', 1]
              ].map(([id, starts, n], i) => (
                <Tr key={String(id)} interactive selected={i === 1}>
                  <Td className="font-medium text-fg">{id}</Td>
                  <Td mono>{starts}</Td>
                  <Td align="right" className="tabular">
                    {n}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <CardFooter>Footer with a note · 3 rows</CardFooter>
        </Card>
        <Card className="flex h-[300px] flex-col overflow-hidden">
          <CardHeader title="Code editor" description="JSON, store-style undo, lint marks." />
          <div className="min-h-0 flex-1 border-t border-line">
            <CodeEditor value={code} onChange={setCode} markers={markers} label="Example JSON" />
          </div>
        </Card>
      </div>
    </Page>
  );
}
