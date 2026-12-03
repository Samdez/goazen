import { GlobalConfig } from 'payload'
import { isAdmin } from '../(payload)/access/isAdmin'

export const Notifications: GlobalConfig = {
  slug: 'notifications',
  label: 'Notifications',
  access: {
    read: isAdmin,
    update: isAdmin,
  },
  fields: [
    {
      name: 'eventSubmissionEmails',
      label: 'Recevoir un mail à chaque event soumis via le formulaire',
      type: 'checkbox',
      defaultValue: true,
    },
  ],
}
