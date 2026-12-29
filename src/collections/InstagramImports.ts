import type { CollectionConfig } from 'payload'
import { isAdmin } from '@/app/(payload)/access/isAdmin'

/**
 * Journal des posts Instagram reçus du robot (voir robot-instagram/README.md).
 * `post_id` est unique : c'est lui qui empêche d'importer deux fois un post.
 * Pour relancer un post : voir robot-instagram/README.md.
 */
const InstagramImports: CollectionConfig = {
  slug: 'instagram-imports',
  labels: { singular: 'Import Instagram', plural: 'Imports Instagram' },
  access: {
    read: isAdmin,
    create: isAdmin,
    update: isAdmin,
    delete: isAdmin,
  },
  admin: {
    useAsTitle: 'post_url',
    defaultColumns: ['post_url', 'author', 'status', 'note', 'createdAt'],
  },
  fields: [
    { name: 'post_id', type: 'text', required: true, unique: true, admin: { readOnly: true } },
    { name: 'post_url', type: 'text', required: true, admin: { readOnly: true } },
    { name: 'author', type: 'text', admin: { readOnly: true } },
    {
      name: 'status',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: 'En cours', value: 'en_cours' },
        { label: 'Importé', value: 'importe' },
        { label: 'Aucun event créé', value: 'sans_event' },
        { label: 'Échec', value: 'echec' },
      ],
    },
    { name: 'attempts', type: 'number', defaultValue: 1, admin: { readOnly: true } },
    { name: 'note', type: 'textarea' },
    { name: 'events', type: 'relationship', relationTo: 'events', hasMany: true },
  ],
}

export default InstagramImports
