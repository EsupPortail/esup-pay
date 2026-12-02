/**
 * Licensed to ESUP-Portail under one or more contributor license
 * agreements. See the NOTICE file distributed with this work for
 * additional information regarding copyright ownership.
 *
 * ESUP-Portail licenses this file to you under the Apache License,
 * Version 2.0 (the "License"); you may not use this file except in
 * compliance with the License. You may obtain a copy of the License at:
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package org.esupportail.pay.domain;

import java.io.Serializable;
import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.EqualsAndHashCode;

@Entity
@Table(name = "payment_export_user_token", indexes = {
    @Index(name = "payment_export_user_token_lookup", columnList = "event_id, digest", unique = true)
})
public class PaymentExportToken {

    @Embeddable
    @EqualsAndHashCode
    public static class Key implements Serializable {
        @Column(name = "event_id", nullable = false)
        private Long eventId;

        @Column(nullable = false)
        private String username;

        protected Key() {
        }

        public Key(Long eventId, String username) {
            this.eventId = eventId;
            this.username = username;
        }

        public Long getEventId() {
            return eventId;
        }
    }

    @EmbeddedId
    private Key key;

    @Column(nullable = false, length = 64)
    private String digest;

    @Column(nullable = false)
    private Instant expiresAt;

    protected PaymentExportToken() {
    }

    public PaymentExportToken(Key key, String digest, Instant expiresAt) {
        this.key = key;
        this.digest = digest;
        this.expiresAt = expiresAt;
    }

    public Key getKey() {
        return key;
    }

    public String getDigest() {
        return digest;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }
}
