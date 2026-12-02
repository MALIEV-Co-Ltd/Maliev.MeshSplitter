import columnUrl from '../assets/projects/folded-column.3mf?url&no-inline'
import plateUrl from '../assets/projects/splice-plate.stl?url&no-inline'
import columnImage from '../assets/projects/folded-column.webp'
import plateImage from '../assets/projects/splice-plate.webp'

export const guideProjects = [
  {
    id: 'folded-column',
    filename: 'folded-column.3mf',
    url: columnUrl,
    image: columnImage,
    type: 'model/3mf',
    name: { en: 'Folded column', th: 'ประติมากรรมเสาพับ' },
    detail: { en: '300 mm tall · 3MF', th: 'สูง 300 มม. · 3MF' },
  },
  {
    id: 'splice-plate',
    filename: 'splice-plate.stl',
    url: plateUrl,
    image: plateImage,
    type: 'model/stl',
    name: { en: 'Splice plate', th: 'แผ่นต่อชิ้นงาน' },
    detail: { en: '260 mm long · STL', th: 'ยาว 260 มม. · STL' },
  },
]

export async function readGuideProject(project) {
  const response = await fetch(project.url)
  if (!response.ok) throw new Error('Sample file unavailable')
  return new File([await response.arrayBuffer()], project.filename, { type: project.type })
}
