/* One neutral lucide icon per starter topic id (brief 4.5). Plain pictograms only — nothing that stands for a belief, a party,
   a health condition or an orientation. An id this build does not know gets the generic hash mark. */
import {
  BookOpenIcon, BriefcaseIcon, CameraIcon, CarIcon, ClapperboardIcon, CpuIcon, DumbbellIcon, FlaskConicalIcon, GamepadIcon,
  GoalIcon, GraduationCapIcon, HashIcon, LandmarkIcon, LaughIcon, MusicIcon, TreesIcon, PawPrintIcon, PaletteIcon, PlaneIcon,
  ScissorsIcon, ShirtIcon, SparklesIcon, SproutIcon, TrophyIcon, UtensilsIcon,
} from 'lucide-react'

const ICONS = {
  music: MusicIcon, movies_series: ClapperboardIcon, comedy: LaughIcon, gaming: GamepadIcon, anime_comics: SparklesIcon,
  football: GoalIcon, sports_other: TrophyIcon, fitness: DumbbellIcon,
  technology: CpuIcon, science: FlaskConicalIcon, education: GraduationCapIcon, books_poetry: BookOpenIcon, history: LandmarkIcon, business_money: BriefcaseIcon,
  art_design: PaletteIcon, photography: CameraIcon, fashion_beauty: ShirtIcon, diy_crafts: ScissorsIcon,
  food_cooking: UtensilsIcon, travel: PlaneIcon, nature_outdoors: TreesIcon, pets_animals: PawPrintIcon, cars: CarIcon, home_garden: SproutIcon,
}

export function TopicIcon({ id, className }) {
  const Glyph = ICONS[id] || HashIcon
  return <Glyph aria-hidden="true" className={className}/>
}
