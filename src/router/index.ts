import { createRouter, createWebHashHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [{ path: '/', redirect: '/overview' }, { path: '/overview', component: () => import('@/views/OverviewView.vue') }],
})
