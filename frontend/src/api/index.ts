import axios from 'axios'
import type {
  UploadResponse,
  ModelDetail,
  TableDetail,
  ERGraph,
} from '../types'

const api = axios.create({
  baseURL: '/api/v1',
})

export async function uploadPdm(file: File): Promise<UploadResponse> {
  const formData = new FormData()
  formData.append('file', file)
  const { data } = await api.post<UploadResponse>('/pdm/upload', formData)
  return data
}

export async function getModel(modelId: string): Promise<ModelDetail> {
  const { data } = await api.get<ModelDetail>(`/models/${modelId}`)
  return data
}

export async function getTable(tableId: string): Promise<TableDetail> {
  const { data } = await api.get<TableDetail>(`/tables/${tableId}`)
  return data
}

export async function getGraph(modelId: string): Promise<ERGraph> {
  const { data } = await api.get<ERGraph>(`/models/${modelId}/graph`)
  return data
}
