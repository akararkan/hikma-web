/* /dev/ui — the component gallery (development builds only; the route is not registered in production).
   One screen to judge the theme: every shadcn primitive the port uses, on the real tokens, light and dark. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Page, PageHeader, Pills, Seam, Row, EmptyState, ListSkeleton } from '../components/nibras/kit.jsx'

const SWATCHES = ['background', 'card', 'muted', 'secondary', 'accent', 'primary', 'destructive', 'seam', 'like', 'success', 'bubble-out', 'bubble-in', 'story-ring', 'scholar']

function Block({ title, children }) {
  return <section className="flex flex-col gap-3 px-4 py-6 sm:px-0"><h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>{children}</section>
}

export function DevUiPage() {
  const [pill, setPill] = React.useState('a')
  const [dark, setDark] = React.useState(() => document.documentElement.classList.contains('dark'))
  const flip = () => { const d = !dark; setDark(d); document.documentElement.classList.toggle('dark', d); d ? document.documentElement.setAttribute('data-theme', 'dark') : document.documentElement.removeAttribute('data-theme') }
  return (
    <Page width="content">
      <PageHeader title="UI gallery" subtitle="shadcn/ui on the Nibras tokens. Development only." actions={<Button variant="outline" onClick={flip}>{dark ? 'Light' : 'Dark'}</Button>}/>
      <Block title="Colours">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
          {SWATCHES.map(s => (
            <div key={s} className="overflow-hidden rounded-card border border-border">
              <div className="h-12" style={{ background: `var(--${s})` }}/>
              <div className="bg-card px-2 py-1.5 text-xs text-card-foreground">{s}</div>
            </div>
          ))}
        </div>
      </Block>
      <Block title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Follow</Button><Button variant="secondary">Following</Button><Button variant="outline">Message</Button>
          <Button variant="ghost">Cancel</Button><Button variant="destructive">Delete</Button><Button variant="link">See more</Button>
          <Button size="sm">Small</Button><Button size="lg">Large</Button><Button disabled>Disabled</Button>
        </div>
      </Block>
      <Block title="Filter pills and tabs">
        <Pills label="Example" value={pill} onChange={setPill} items={[{ value: 'a', label: 'For you' }, { value: 'b', label: 'Following' }, { value: 'c', label: 'Research', count: 12 }]}/>
        <Tabs defaultValue="one"><TabsList><TabsTrigger value="one">Posts</TabsTrigger><TabsTrigger value="two">Reels</TabsTrigger></TabsList>
          <TabsContent value="one" className="text-sm text-muted-foreground">First tab.</TabsContent><TabsContent value="two" className="text-sm text-muted-foreground">Second tab.</TabsContent></Tabs>
      </Block>
      <Block title="Form">
        <div className="grid max-w-[28rem] gap-3">
          <Label htmlFor="g-name">Name</Label><Input id="g-name" placeholder="Your name"/>
          <Label htmlFor="g-bio">Bio</Label><Textarea id="g-bio" placeholder="A few words about you"/>
          <div className="flex items-center gap-3"><Switch id="g-sw" defaultChecked/><Label htmlFor="g-sw">Private account</Label></div>
          <div className="flex items-center gap-3"><Checkbox id="g-cb" defaultChecked/><Label htmlFor="g-cb">Remember this device</Label></div>
          <RadioGroup defaultValue="f"><div className="flex items-center gap-3"><RadioGroupItem value="f" id="g-r1"/><Label htmlFor="g-r1">Followers</Label></div><div className="flex items-center gap-3"><RadioGroupItem value="m" id="g-r2"/><Label htmlFor="g-r2">Only me</Label></div></RadioGroup>
        </div>
      </Block>
      <Block title="Badges, progress, skeleton">
        <div className="flex flex-wrap items-center gap-2"><Badge>New</Badge><Badge variant="secondary">Answered</Badge><Badge variant="outline">Draft</Badge><Badge variant="destructive">Removed</Badge></div>
        <Progress value={62}/>
        <ListSkeleton rows={2}/>
        <Skeleton className="h-24 w-full"/>
      </Block>
      <Block title="Overlays">
        <div className="flex flex-wrap gap-2">
          <Dialog><DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
            <DialogContent><DialogHeader><DialogTitle>Delete this post?</DialogTitle><DialogDescription>This cannot be undone.</DialogDescription></DialogHeader></DialogContent></Dialog>
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline">Open menu</Button></DropdownMenuTrigger>
            <DropdownMenuContent><DropdownMenuItem>Edit</DropdownMenuItem><DropdownMenuItem>Share</DropdownMenuItem><DropdownMenuItem variant="destructive">Delete</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
        </div>
      </Block>
      <Block title="Feed rows (square) and a card (round)">
        <div className="-mx-4 sm:mx-0">
          <Row className="px-4 py-4 text-foreground">A feed row: square, on the page colour.</Row><Seam/><Row className="px-4 py-4 text-foreground">The next row.</Row>
        </div>
        <Card><CardHeader><CardTitle>Suggested for you</CardTitle><CardDescription>Cards outside the feed keep their radius.</CardDescription></CardHeader><CardContent><Separator/></CardContent></Card>
        <EmptyState title="Nothing here yet" text="Empty states look like this." action={<Button>Create</Button>}/>
      </Block>
    </Page>
  )
}
